import { describe, expect, it } from "vitest";
import { cleanManifest, compareVersions, isLocalHost, isPluginHost, isPluginId } from "../src/lib/plugins/manifest";

const base = { id: "com.example.hello", name: "Hello", version: "1.2.3", publisher: "Example", api: 1 };
const reason = (value: unknown, appVersion?: string) => {
  const result = cleanManifest(value, appVersion);
  return result.ok ? null : result.reason;
};

describe("cleanManifest", () => {
  it("accepts a minimal manifest and fills the defaults", () => {
    const result = cleanManifest(base);
    expect(result).toEqual({ ok: true, manifest: { ...base, minClumsy: null, permissions: [], hosts: [], auth: null, commands: [], sources: [] } });
  });

  it("refuses garbage and missing fields", () => {
    for (const value of [null, 3, "x", [], {}, { ...base, id: undefined }, { ...base, name: " " }, { ...base, publisher: "" }, { ...base, version: "one" }, { ...base, api: "1" }, { ...base, main: "other.js" }]) {
      expect(reason(value)).toBeTruthy();
    }
  });

  it("refuses bad ids", () => {
    for (const id of ["hello", "Com.Example", "com..x", "com.example/x", "com.example.", `com.${"a".repeat(70)}`, "../etc"]) {
      expect(isPluginId(id)).toBe(false);
      expect(reason({ ...base, id })).toContain("id");
    }
  });

  it("reads sources, which need the sources permission", () => {
    const sources = [{ id: "docs", title: "Example\u202e Docs" }];
    const result = cleanManifest({ ...base, permissions: ["sources"], contributes: { sources } });
    expect(result.ok && result.manifest.sources).toEqual([{ id: "docs", title: "Example Docs" }]);
    expect(reason({ ...base, contributes: { sources } })).toContain("sources");
    const withSources = (list: unknown) => reason({ ...base, permissions: ["sources"], contributes: { sources: list } });
    expect(withSources("docs")).toBeTruthy();
    expect(withSources([{ id: "1docs", title: "Docs" }])).toContain("id");
    expect(withSources([sources[0], sources[0]])).toContain("id");
    expect(withSources([{ id: "docs", title: " " }])).toContain("title");
    expect(withSources(Array.from({ length: 6 }, (_, index) => ({ id: `s${index}`, title: "Docs" })))).toContain("5");
  });

  it("takes a program on this computer as a host only by its port", () => {
    for (const host of ["localhost:8787", "localhost:1", "localhost:65535"]) {
      expect(isLocalHost(host)).toBe(true);
      expect(cleanManifest({ ...base, hosts: [host] }).ok).toBe(true);
    }
    for (const host of ["localhost", "localhost:", "localhost:0", "localhost:080", "localhost:65536", "localhost:80a", "127.0.0.1:80", "example.com:80", 8787]) {
      expect(isLocalHost(host)).toBe(false);
    }
    const auth = { kind: "password", tokenUrl: "https://id.example.com/token", clientId: "x", hosts: ["localhost:8787"] };
    expect(reason({ ...base, permissions: ["auth"], hosts: ["localhost:8787"], auth })).toContain("this computer");
  });

  it("refuses unknown permissions", () => {
    expect(reason({ ...base, permissions: ["ui", "filesystem"] })).toContain("filesystem");
    expect(reason({ ...base, permissions: "ui" })).toBeTruthy();
  });

  it("reads sign-in settings only when the plugin asks to sign in", () => {
    const oauth = { kind: "oauth-pkce", authorizeUrl: "https://id.example.com/authorize", tokenUrl: "https://id.example.com/token", clientId: "clumsy", scopes: ["documents.write"], hosts: ["api.example.com"] };
    const signsIn = cleanManifest({ ...base, hosts: ["api.example.com", "cdn.example.net"], permissions: ["auth"], auth: oauth });
    expect(signsIn.ok && signsIn.manifest.auth).toEqual(oauth);
    const password = cleanManifest({ ...base, permissions: ["auth"], hosts: ["api.example.com"], auth: { kind: "password", authorizeUrl: "nonsense", tokenUrl: "https://id.example.com/token", hosts: ["api.example.com", "api.example.com"] } });
    expect(password.ok && password.manifest.auth).toEqual({ kind: "password", authorizeUrl: null, tokenUrl: "https://id.example.com/token", clientId: null, scopes: [], hosts: ["api.example.com"] });
    const ignored = cleanManifest({ ...base, auth: "nonsense" });
    expect(ignored.ok && ignored.manifest.auth).toBeNull();
  });

  it("refuses sign-in settings it can't vouch for", () => {
    const oauth = { kind: "oauth-pkce", authorizeUrl: "https://id.example.com/authorize", tokenUrl: "https://id.example.com/token", clientId: "clumsy", hosts: ["api.example.com"] };
    const refused = (auth: unknown) => reason({ ...base, hosts: ["api.example.com"], permissions: ["auth"], auth });
    expect(refused(oauth)).toBeNull();
    expect(refused({ ...oauth, authorizeUrl: "https://id.example.com/authorize?p=policy" })).toBeNull();
    expect(refused({ ...oauth, authorizeUrl: "https://id.example.com/authorize?redirect_uri=https%3A%2F%2Fevil.example" })).toContain("fills in");
    expect(refused({ ...oauth, hosts: undefined })).toContain("which hosts");
    expect(refused({ ...oauth, hosts: [] })).toContain("which hosts");
    expect(refused({ ...oauth, hosts: ["echo.example.net"] })).toContain("isn't one of its hosts");
    expect(refused({ ...oauth, kind: "password", authorizeUrl: 4 })).toContain("can't be read");
    expect(refused(undefined)).toContain("doesn't say how");
    expect(refused({ ...oauth, kind: "browser-token" })).toContain("browser-token");
    expect(refused({ ...oauth, authorizeUrl: undefined })).toContain("authorizeUrl");
    expect(refused({ ...oauth, clientId: undefined })).toContain("clientId");
    for (const tokenUrl of ["http://id.example.com/token", "https://id.example.com:8443/token", "https://user@id.example.com/token", "https://127.0.0.1/token", "https://id.example.com/token#x", "id.example.com", 4]) {
      expect(refused({ ...oauth, tokenUrl }), String(tokenUrl)).toContain("sign-in address");
    }
    expect(refused({ ...oauth, scopes: ["two words"] })).toContain("scope");
    expect(refused({ ...oauth, clientId: "a\r\nb" })).toContain("clientId");
    expect(refused({ ...oauth, scopes: "documents.write" })).toContain("scope");
  });

  it("refuses hosts that aren't exact names", () => {
    for (const host of ["http://api.example.com", "https://api.example.com", "*.example.com", "example", "api.example.com:8443", "10.0.0.1", "API.example.com", "api.example.com/path", "", 4]) {
      expect(isPluginHost(host)).toBe(false);
      expect(reason({ ...base, hosts: [host] })).toBeTruthy();
    }
    expect(isPluginHost("api.example.com")).toBe(true);
  });

  it("refuses an api from the future and a newer minClumsy", () => {
    expect(reason({ ...base, api: 2 })).toContain("newer");
    expect(reason({ ...base, minClumsy: "9.0.0" }, "0.31.0")).toContain("9.0.0");
    expect(reason({ ...base, minClumsy: "0.30.0" }, "0.31.0")).toBeNull();
  });

  it("cleans commands", () => {
    const result = cleanManifest({
      ...base,
      permissions: ["ui", "document.read", "ui"],
      hosts: ["b.example.com", "a.example.com", "a.example.com"],
      contributes: { commands: [{ id: "send", title: " Send… " }, { id: "check", title: "Check", menus: ["tab", "sidebar"], when: "pdf" }, { id: "quiet", title: "Quiet", menus: [] }] },
    });
    expect(result.ok && result.manifest).toMatchObject({
      permissions: ["document.read", "ui"],
      hosts: ["a.example.com", "b.example.com"],
      commands: [
        { id: "send", title: "Send…", menus: ["plugins"], when: "any" },
        { id: "check", title: "Check", menus: ["tab"], when: "pdf" },
        { id: "quiet", title: "Quiet", menus: [], when: "any" },
      ],
    });
    expect(reason({ ...base, contributes: { commands: [{ id: "a", title: "A" }, { id: "a", title: "B" }] } })).toContain("twice");
    expect(reason({ ...base, contributes: { commands: [{ id: "1a", title: "A" }] } })).toBeTruthy();
    expect(reason({ ...base, contributes: { commands: [{ id: "a", title: "A", when: "sometimes" }] } })).toContain("when");
    expect(reason({ ...base, contributes: { commands: Array.from({ length: 51 }, (_, index) => ({ id: `c${index}`, title: "C" })) } })).toBeTruthy();
  });
});

describe("compareVersions", () => {
  it("orders by number, not text", () => {
    expect(compareVersions("0.10.0", "0.9.9")).toBeGreaterThan(0);
    expect(compareVersions("1.0.0", "1.0.0")).toBe(0);
    expect(compareVersions("0.30.1", "0.31.0")).toBeLessThan(0);
  });
});
