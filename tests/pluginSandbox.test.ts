import { describe, expect, it } from "vitest";
import { publicMethods } from "../src/lib/plugins/hostApi";
import { createSandbox, type LogLevel, type SandboxHost } from "../src/lib/plugins/sandbox";

function recordingHost(answers: Record<string, (args: unknown[]) => unknown> = {}) {
  const logs: Array<[LogLevel, string]> = [];
  const calls: Array<[string, unknown[]]> = [];
  const host: SandboxHost = {
    call: async (method, args) => {
      calls.push([method, args]);
      if (!answers[method]) {
        throw new Error(`clumsy.${method} isn't allowed here.`);
      }
      return answers[method](args);
    },
    log: (level, text) => logs.push([level, text]),
    randomId: () => "id-1",
  };
  return { host, logs, calls };
}

describe("the plugin sandbox", () => {
  it("registers a command and runs it with its context", async () => {
    const { host, logs } = recordingHost();
    const sandbox = await createSandbox(`clumsy.commands.register("hello", (ctx) => console.log("hi", ctx.document.name, clumsy.randomId()));`, host);
    expect(sandbox.commands()).toEqual(["hello"]);
    await sandbox.run("hello", { document: { name: "Plan.pdf" } });
    expect(logs).toEqual([["log", "hi Plan.pdf id-1"]]);
    sandbox.dispose();
  });

  it("awaits host calls and hands their answers back", async () => {
    const { host, calls, logs } = recordingHost({
      "storage.get": () => ({ count: 2 }),
      "storage.set": () => undefined,
      "http.request": () => ({ status: 200, headers: { "content-type": "application/json" }, body: '{"known":true}' }),
    });
    const source = `clumsy.commands.register("go", async () => {
      const saved = await clumsy.storage.get("state");
      await clumsy.storage.set("state", { count: saved.count + 1 });
      const response = await clumsy.http.request({ url: "https://api.example.com/check", method: "POST", body: { json: { a: 1 } } });
      console.log(response.status, response.json().known, response.text().length);
    });`;
    const sandbox = await createSandbox(source, host);
    await sandbox.run("go", { document: null });
    expect(calls.map(([method]) => method)).toEqual(["storage.get", "storage.set", "http.request"]);
    expect(calls[1][1]).toEqual(["state", { count: 3 }]);
    expect(logs).toEqual([["log", "200 true 14"]]);
    sandbox.dispose();
  });

  it("turns a refused host call into an error the plugin can catch", async () => {
    const { host, logs } = recordingHost();
    const sandbox = await createSandbox(`clumsy.commands.register("go", async () => { try { await clumsy.ui.message("x"); } catch (error) { console.warn(error.message); } });`, host);
    await sandbox.run("go", { document: null });
    expect(logs).toEqual([["warn", "clumsy.ui.message isn't allowed here."]]);
    sandbox.dispose();
  });

  it("reports a thrown error with the plugin's own line number", async () => {
    const { host } = recordingHost();
    const sandbox = await createSandbox(`clumsy.commands.register("boom", () => {\n  const nothing = null;\n  nothing.field;\n});`, host);
    await expect(sandbox.run("boom", { document: null })).rejects.toThrow(/TypeError[\s\S]*main\.js:3/);
    sandbox.dispose();
  });

  it("reports a syntax error when the plugin loads", async () => {
    const { host } = recordingHost();
    await expect(createSandbox("clumsy.commands.register(", host)).rejects.toThrow(/SyntaxError/);
  });

  it("refuses a command the plugin never registered", async () => {
    const { host } = recordingHost();
    const sandbox = await createSandbox("", host);
    await expect(sandbox.run("missing", { document: null })).rejects.toThrow(/didn't register/);
    sandbox.dispose();
  });

  it("interrupts an endless loop", async () => {
    const { host } = recordingHost();
    const sandbox = await createSandbox(`clumsy.commands.register("spin", () => { for (;;) {} });`, host, { sliceMs: 100 });
    await expect(sandbox.run("spin", { document: null })).rejects.toThrow(/too long/);
    sandbox.dispose();
  });

  it("interrupts a loop that starts after an await", async () => {
    const { host } = recordingHost({ "storage.get": () => null });
    const sandbox = await createSandbox(`clumsy.commands.register("spin", async () => { await clumsy.storage.get("x"); for (;;) {} });`, host, { sliceMs: 100 });
    await expect(sandbox.run("spin", { document: null })).rejects.toThrow(/too long/);
    sandbox.dispose();
  });

  it("stops a plugin that takes too much memory", async () => {
    const { host } = recordingHost();
    const sandbox = await createSandbox(`clumsy.commands.register("hog", () => { const kept = []; for (;;) kept.push(new Array(100000).fill("x")); });`, host, { memoryBytes: 8 * 1024 * 1024, sliceMs: 10000 });
    await expect(sandbox.run("hog", { document: null })).rejects.toThrow(/memory|too long/);
    sandbox.dispose();
  }, 30000);

  it("has no browser, network, or timers of its own", async () => {
    const { host, logs } = recordingHost();
    const source = `clumsy.commands.register("look", () => console.log(["fetch", "XMLHttpRequest", "indexedDB", "setTimeout", "window", "self", "postMessage", "importScripts", "WebAssembly", "require", "process"].filter((name) => typeof globalThis[name] !== "undefined").join(",") || "none"));`;
    const sandbox = await createSandbox(source, host);
    await sandbox.run("look", { document: null });
    expect(logs).toEqual([["log", "none"]]);
    sandbox.dispose();
  });

  it("can't replace the API it was handed", async () => {
    const { host, logs } = recordingHost();
    const sandbox = await createSandbox(`"use strict"; clumsy.commands.register("go", () => { try { clumsy.ui.message = () => 1; } catch (error) { console.log(error.name); } });`, host);
    await sandbox.run("go", { document: null });
    expect(logs).toEqual([["log", "TypeError"]]);
    sandbox.dispose();
  });

  it("exposes exactly the methods in the host API table", async () => {
    const { host } = recordingHost();
    const sandbox = await createSandbox("", host);
    expect(sandbox.surface()).toEqual(publicMethods());
    sandbox.dispose();
  });
});
