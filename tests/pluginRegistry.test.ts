import { describe, expect, it } from "vitest";
import { commandById, commands } from "../src/lib/commands";
import { documentMenu, type MenuContext } from "../src/lib/documentMenu";
import { layoutCommands, menuLayout } from "../src/lib/menu";
import { hostMethods, type HostMethodName, linkRefusal, publicMethods, refusal } from "../src/lib/plugins/hostApi";
import { permissionNames } from "../src/lib/plugins/manifest";
import { buildOf, commandsIn, isPluginCommandId, type ListedPlugin, menuGroups, menuItemsFor, paletteEntries, parsePluginCommand, pluginCommandId, pluginCommands, pluginEntry, whenMatches } from "../src/lib/plugins/registry";
import { tabMenu } from "../src/lib/tabMenu";

const manifest = {
  id: "com.example.sign",
  name: "Sign",
  version: "1.0.0",
  publisher: "Example",
  api: 1,
  permissions: ["document.read", "document.send", "ui"],
  hosts: ["api.example.com"],
  contributes: {
    commands: [
      { id: "send", title: "Send for Signing…", menus: ["plugins", "tab", "document"], when: "pdf" },
      { id: "status", title: "Check Status", menus: ["plugins"], when: "always" },
      { id: "hidden", title: "Hidden", menus: [], when: "markdown" },
    ],
  },
};
const listed = (extra: Partial<ListedPlugin> = {}): ListedPlugin => ({ id: manifest.id, manifest, enabled: true, folder: null, grants: [], permissions: ["document.read", "ui", "storage"], hosts: ["api.example.com", "other.example.com"], problem: null, ...extra });

describe("pluginEntry", () => {
  it("grants only what the manifest asks for and what was approved", () => {
    const entry = pluginEntry(listed());
    expect(entry.permissions).toEqual(["document.read", "ui"]);
    expect(entry.hosts).toEqual(["api.example.com"]);
    expect(entry.problem).toBeNull();
  });

  it("gives a broken or mismatched manifest no grant and a reason", () => {
    expect(pluginEntry(listed({ manifest: { ...manifest, api: 9 } }))).toMatchObject({ manifest: null, permissions: [], hosts: [], problem: expect.stringContaining("newer") });
    expect(pluginEntry(listed({ id: "com.example.other" }))).toMatchObject({ manifest: null, permissions: [], problem: expect.stringContaining("id") });
    expect(pluginEntry(listed({ manifest: null, problem: "Its files are missing." }))).toMatchObject({ manifest: null, name: manifest.id, problem: "Its files are missing." });
  });
});

describe("buildOf", () => {
  it("changes when a plugin is replaced without a new version", () => {
    const build = (revision: number) => buildOf(pluginEntry(listed({ revision })));
    expect(build(1)).not.toBe(build(2));
    expect(build(1)).toBe(build(1));
  });
});

describe("generated commands", () => {
  const all = pluginCommands([pluginEntry(listed())]);

  it("namespaces ids and round-trips them", () => {
    expect(all.map((command) => command.id)).toEqual(["plugin:com.example.sign/send", "plugin:com.example.sign/status", "plugin:com.example.sign/hidden"]);
    expect(parsePluginCommand(pluginCommandId("com.example.sign", "send"))).toEqual({ pluginId: "com.example.sign", command: "send" });
    expect(isPluginCommandId("save")).toBe(false);
    expect(parsePluginCommand("plugin:nope")).toBeNull();
  });

  it("never collides with Clumsy's own commands or the menu layout", () => {
    expect(commands.some((command) => isPluginCommandId(command.id))).toBe(false);
    expect(menuLayout.flatMap(([, slots]) => layoutCommands(slots)).some(isPluginCommandId)).toBe(false);
    expect(all.some((command) => commandById.has(command.id as never))).toBe(false);
  });

  it("are absent when the plugin is off, broken, or plugins are in safe mode", () => {
    expect(pluginCommands([pluginEntry(listed({ enabled: false }))])).toEqual([]);
    expect(pluginCommands([pluginEntry(listed({ manifest: { ...manifest, api: 9 } }))])).toEqual([]);
    expect(pluginCommands([pluginEntry(listed())], true)).toEqual([]);
  });

  it("are placed where the manifest says", () => {
    expect(commandsIn(all, "tab", "document").map((command) => command.command)).toEqual(["send"]);
    expect(commandsIn(all, "tab", "markdown")).toEqual([]);
    expect(menuItemsFor(all, "document", "document")).toEqual([{ id: "plugin:com.example.sign/send", label: "Send for Signing…" }]);
    expect(menuGroups(all)).toEqual([
      { pluginId: "com.example.sign", name: "Sign", items: [{ id: "plugin:com.example.sign/send", label: "Send for Signing…", when: "pdf" }, { id: "plugin:com.example.sign/status", label: "Check Status", when: "always" }] },
    ]);
    expect(paletteEntries(all, "start")).toEqual([{ id: "plugin:com.example.sign/status", label: "Sign (plugin): Check Status" }]);
    expect(paletteEntries(all, "markdown").map((entry) => entry.label)).toEqual(["Sign (plugin): Check Status", "Sign (plugin): Hidden"]);
    expect(paletteEntries(all, "document")[0].label).toBe("Sign (plugin): Send for Signing");
  });

  it("match tabs by kind", () => {
    expect(whenMatches("always", "start")).toBe(true);
    expect(whenMatches("any", "start")).toBe(false);
    expect(whenMatches("any", "markdown")).toBe(true);
    expect(whenMatches("pdf", "markdown")).toBe(false);
    expect(whenMatches("markdown", "markdown")).toBe(true);
  });

  it("get their own section of the tab and right-click menus", () => {
    const pluginItems = menuItemsFor(all, "tab", "document");
    const tabSections = tabMenu({ tab: { id: "t", kind: "document", path: "/a.pdf", protected: false }, paneTabIds: ["t"], comparable: [], revealLabel: "Reveal", canPrint: true, canSplit: true, pluginItems }).sections;
    expect(tabSections.at(-1)).toEqual({ header: "Plugins", items: [{ kind: "item", id: "plugin:com.example.sign/send", label: "Send for Signing…", enabled: true }] });
    expect(tabMenu({ tab: { id: "t", kind: "document", path: null, protected: false }, paneTabIds: ["t"], comparable: [], revealLabel: "Reveal", canPrint: true, canSplit: true }).sections.some((section) => section.header === "Plugins")).toBe(false);
    const context = { page: 0, pagesCount: 3, selectedPages: [], pageLabels: null, textSelected: false, link: null, activeTool: "select", mark: null, contextTools: [], canGoBack: false, canGoForward: false, canAddComment: false, canPrint: true, scaleValue: "auto", pluginItems } as unknown as MenuContext;
    const { sections } = documentMenu(context).spec;
    expect(sections.at(-2)?.header).toBe("Plugins");
    expect(sections.at(-1)?.header).toBe("Page 1");
  });
});

describe("sign-in state", () => {
  const auth = { kind: "oauth-pkce", authorizeUrl: "https://id.example.com/authorize", tokenUrl: "https://id.example.com/token", clientId: "clumsy", hosts: ["api.example.com"] };
  const manifest = { id: "com.example.hello", name: "Hello", version: "1.0.0", publisher: "Example", api: 1, permissions: ["auth"], hosts: ["api.example.com"], auth };
  const listed = { id: manifest.id, manifest, enabled: true, folder: null, grants: [], permissions: ["auth"], hosts: ["api.example.com"], problem: null };

  it("reads as signed in only when Clumsy says so and the plugin may sign in", () => {
    expect(pluginEntry({ ...listed, signedIn: true }).signedIn).toBe(true);
    expect(pluginEntry(listed).signedIn).toBe(false);
    const unapproved = pluginEntry({ ...listed, permissions: [], signedIn: true });
    expect([unapproved.signedIn, unapproved.permissions]).toEqual([false, []]);
  });
});

describe("host API", () => {
  const everything = { permissions: [...permissionNames], hosts: ["api.example.com"] };
  const names = Object.keys(hostMethods) as HostMethodName[];

  it("has the surface this version documents", () => {
    expect(publicMethods()).toEqual([
      "auth.signIn",
      "auth.signOut",
      "auth.status",
      "commands.register",
      "document.content",
      "document.fingerprint",
      "http.request",
      "links.register",
      "openExternal",
      "randomId",
      "sources.open",
      "sources.register",
      "storage.get",
      "storage.set",
      "ui.bar",
      "ui.confirm",
      "ui.form",
      "ui.message",
      "ui.progress",
      "wait",
    ]);
  });

  it("lets a link only read, open from its sources, check sign-in, and show a message", () => {
    for (const allowed of ["http.request", "auth.status", "ui.message", "ui.progress", "storage.get", "sources.open"]) {
      expect(linkRefusal(allowed, [{ url: "https://api.example.com/" }])).toBeNull();
    }
    for (const refused of ["document.content", "document.fingerprint", "storage.set", "ui.form", "ui.confirm", "ui.bar", "openExternal", "auth.signIn", "auth.signOut", "nope"]) {
      expect(linkRefusal(refused, [])).toContain("from a link");
    }
    expect(linkRefusal("http.request", [{ url: "https://api.example.com/", method: "get" }])).toBeNull();
    for (const options of [{ method: "POST" }, { method: "PUT" }, { body: "x" }, { multipart: [] }]) {
      expect(linkRefusal("http.request", [{ url: "https://api.example.com/", ...options }])).toContain("GET");
    }
  });

  it("refuses every method without its permission", () => {
    for (const name of names) {
      const { permission } = hostMethods[name];
      expect(refusal(name, everything, true)).toBeNull();
      if (permission) {
        expect(refusal(name, { ...everything, permissions: everything.permissions.filter((other) => other !== permission) }, true)).toContain(permission);
      }
    }
  });

  it("refuses network methods without a host", () => {
    for (const name of ["http.request", "openExternal"] as const) {
      expect(refusal(name, { ...everything, hosts: [] }, true)).toContain("host");
    }
  });

  it("refuses everything that reaches outside the sandbox once no command someone ran is in progress", () => {
    const local = ["commands.register", "sources.register", "links.register", "wait", "randomId", "ui.progress.done"];
    for (const name of Object.keys(hostMethods) as HostMethodName[]) {
      if (local.includes(name)) {
        expect(refusal(name, everything, false)).toBeNull();
      } else {
        expect(refusal(name, everything, false), name).toContain("command");
      }
    }
  });

  it("refuses methods that don't exist", () => {
    expect(refusal("auth.token", everything, true)).toContain("doesn't exist");
    expect(refusal("constructor", everything, true)).toContain("doesn't exist");
  });
});
