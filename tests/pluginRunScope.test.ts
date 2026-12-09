import { describe, expect, it } from "vitest";
import { createRunScope, MAX_OPENED, MAX_SOURCE_OPENS, plainText } from "../src/lib/plugins/runScope";

describe("plugin run scope", () => {
  it("lets a plugin reach a document only while a command started on it runs", () => {
    const scope = createRunScope();
    expect(scope.tabOf("p", "key")).toBeNull();
    const leave = scope.enter("p", "key", "tab-1");
    expect(scope.tabOf("p", "key")).toBe("tab-1");
    expect(scope.tabOf("q", "key")).toBeNull();
    expect(scope.tabOf("p", "other")).toBeNull();
    expect(scope.tabOf("p", { key: "key" })).toBeNull();
    leave();
    expect(scope.tabOf("p", "key")).toBeNull();
  });

  it("keeps a document while any command on it still runs", () => {
    const scope = createRunScope();
    const first = scope.enter("p", "key", "tab-1");
    const second = scope.enter("p", "key", "tab-1");
    first();
    first();
    expect(scope.tabOf("p", "key")).toBe("tab-1");
    second();
    expect(scope.tabOf("p", "key")).toBeNull();
  });

  it("gives a command without a document nothing", () => {
    const scope = createRunScope();
    scope.enter("p", null, "tab-1")();
    expect(scope.tabOf("p", "tab:tab-1")).toBeNull();
  });

  it("limits how many pages one command opens", () => {
    const scope = createRunScope();
    for (let index = 0; index < MAX_OPENED; index += 1) {
      expect(scope.mayOpen("p")).toBe(true);
    }
    expect(scope.mayOpen("p")).toBe(false);
    expect(scope.mayOpen("q")).toBe(true);
    scope.idle("p");
    expect(scope.mayOpen("p")).toBe(true);
    const tabs = Array.from({ length: MAX_SOURCE_OPENS + 1 }, () => scope.mayOpenTab("p"));
    expect(tabs.filter(Boolean)).toHaveLength(MAX_SOURCE_OPENS);
    scope.idle("p");
    expect(scope.mayOpenTab("p")).toBe(true);
  });

  it("counts a plugin as only following a link until another run joins", () => {
    const scope = createRunScope();
    expect(scope.linkOnly("p")).toBe(false);
    const link = scope.begin("p", true);
    expect(scope.linkOnly("p")).toBe(true);
    const command = scope.begin("p", false);
    expect(scope.linkOnly("p")).toBe(false);
    command();
    command();
    expect(scope.linkOnly("p")).toBe(true);
    link();
    expect(scope.linkOnly("p")).toBe(false);
  });

  it("knows when a plugin follows a link and waits until it has no runs", async () => {
    const scope = createRunScope();
    await scope.whenIdle("p");
    const link = scope.begin("p", true);
    const command = scope.begin("p", false);
    expect(scope.linking("p") && scope.busy("p")).toBe(true);
    let idle = false;
    const waited = scope.whenIdle("p").then(() => (idle = true));
    link();
    expect(scope.linking("p")).toBe(false);
    await Promise.resolve();
    expect(idle).toBe(false);
    command();
    await waited;
    expect(idle && !scope.busy("p")).toBe(true);
  });

  it("strips characters that hide or reorder text", () => {
    expect(plainText("Si\u202egned \u200bby\u0007 you\nline", 100)).toBe("Signed by you\nline");
    expect(plainText("abcdef", 3)).toBe("abc");
    expect(plainText(undefined, 10)).toBe("");
  });

  it("waits for a plugin's calls that are still in flight", async () => {
    const scope = createRunScope();
    let finish: () => void = () => undefined;
    void scope.track("p", new Promise<void>((resolve) => (finish = resolve)));
    void scope.track("p", Promise.reject(new Error("refused"))).catch(() => undefined);
    let done = false;
    const waiting = scope.settled("p").then(() => (done = true));
    await scope.settled("q");
    await Promise.resolve();
    expect(done).toBe(false);
    finish();
    await waiting;
    expect(done).toBe(true);
  });
});
