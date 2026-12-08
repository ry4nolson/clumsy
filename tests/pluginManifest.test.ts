import { describe, expect, it } from "vitest";
import { cleanManifest, compareVersions, isPluginHost, isPluginId } from "../src/lib/plugins/manifest";

const base = { id: "com.example.hello", name: "Hello", version: "1.2.3", publisher: "Example", api: 1 };
const reason = (value: unknown, appVersion?: string) => {
  const result = cleanManifest(value, appVersion);
  return result.ok ? null : result.reason;
};

describe("cleanManifest", () => {
  it("accepts a minimal manifest and fills the defaults", () => {
    const result = cleanManifest(base);
    expect(result).toEqual({ ok: true, manifest: { ...base, minClumsy: null, permissions: [], hosts: [], commands: [] } });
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

  it("refuses unknown permissions, including auth for now", () => {
    expect(reason({ ...base, permissions: ["ui", "filesystem"] })).toContain("filesystem");
    expect(reason({ ...base, permissions: ["auth"] })).toContain("auth");
    expect(reason({ ...base, permissions: "ui" })).toBeTruthy();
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
