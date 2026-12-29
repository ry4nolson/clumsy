import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PluginWorkerMessage, PluginWorkerRequest } from "../src/lib/plugins/workerMain";
import { createPluginHost, MISSED_PINGS, PING_MS, type PluginHostHooks, type WorkerLike } from "../src/lib/plugins/host";
import { MAX_PROMPTS, PROMPT_LIMIT_MESSAGE, RUN_LIMIT_MESSAGE, RUN_LIMIT_MS, shownError, STUCK_MESSAGE } from "../src/lib/plugins/hostApi";
import { permissionNames } from "../src/lib/plugins/manifest";

type FakeWorker = WorkerLike & { sent: PluginWorkerRequest[]; emit: (message: PluginWorkerMessage) => void; terminated: boolean; answersPings: boolean };

function fakeWorker(): FakeWorker {
  const worker: FakeWorker = {
    sent: [],
    terminated: false,
    answersPings: true,
    onmessage: null,
    onerror: null,
    emit: (message) => worker.onmessage?.({ data: message }),
    terminate: () => {
      worker.terminated = true;
    },
    postMessage: (message) => {
      worker.sent.push(message);
      if (message.op === "ping" && worker.answersPings) {
        worker.emit({ type: "pong" });
      }
    },
  };
  return worker;
}

function setup(overrides: Partial<PluginHostHooks> = {}) {
  const workers: FakeWorker[] = [];
  const hooks: PluginHostHooks = {
    spawn: () => {
      workers.push(fakeWorker());
      return workers.at(-1)!;
    },
    source: async () => "source",
    grant: () => ({ permissions: [...permissionNames], hosts: ["api.example.com"] }),
    handle: vi.fn(async (_plugin: string, method: string) => `handled ${method}`),
    log: vi.fn(),
    idle: vi.fn(),
    stuck: vi.fn(),
    ...overrides,
  };
  return { host: createPluginHost(hooks), hooks, workers };
}

const flush = () => vi.advanceTimersByTimeAsync(0);
const lastOf = (worker: FakeWorker, op: PluginWorkerRequest["op"]) => worker.sent.filter((message) => message.op === op).at(-1);

describe("plugin host", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("starts a worker on the first run and reuses it", async () => {
    const { host, hooks, workers } = setup();
    const first = host.run("p", "go", { document: null });
    await flush();
    expect(workers).toHaveLength(1);
    expect(workers[0].sent[0]).toEqual({ op: "start", source: "source" });
    workers[0].emit({ type: "ready", commands: ["go"] });
    await flush();
    const run = lastOf(workers[0], "run") as Extract<PluginWorkerRequest, { op: "run" }>;
    expect(run).toMatchObject({ command: "go", context: { document: null } });
    expect(host.running("p")).toBe(1);
    workers[0].emit({ type: "done", run: run.run });
    await first;
    expect(hooks.idle).toHaveBeenCalledWith("p");
    const second = host.run("p", "go", {});
    await flush();
    expect(workers).toHaveLength(1);
    workers[0].emit({ type: "done", run: (lastOf(workers[0], "run") as { run: number }).run });
    await second;
  });

  it("asks a source's handler and hands back its answer", async () => {
    const { host, workers } = setup();
    const asked = host.ask("p", "docs", "list", { folder: null, query: "", cursor: null });
    const known = host.sources("p");
    await flush();
    workers[0].emit({ type: "ready", commands: [], sources: [{ id: "docs", save: true }] });
    await flush();
    expect(await known).toEqual([{ id: "docs", save: true }]);
    const ask = lastOf(workers[0], "ask") as Extract<PluginWorkerRequest, { op: "ask" }>;
    expect(ask).toMatchObject({ source: "docs", method: "list", request: { folder: null, query: "", cursor: null } });
    expect(host.running("p")).toBe(1);
    workers[0].emit({ type: "done", run: ask.run, value: { items: [] } });
    expect(await asked).toEqual({ items: [] });
    const failing = host.ask("p", "docs", "open", { ref: "1" });
    await flush();
    workers[0].emit({ type: "done", run: (lastOf(workers[0], "ask") as { run: number }).run, error: "No such document" });
    await expect(failing).rejects.toThrow("No such document");
  });

  it("answers allowed calls and refuses the rest before they reach a handler", async () => {
    const { host, hooks, workers } = setup({ grant: () => ({ permissions: ["storage"], hosts: [] }) });
    void host.run("p", "go", {}).catch(() => undefined);
    await flush();
    workers[0].emit({ type: "ready", commands: [] });
    await flush();
    workers[0].emit({ type: "call", call: 1, method: "storage.get", args: ["a"] });
    workers[0].emit({ type: "call", call: 2, method: "ui.message", args: ["hi"] });
    workers[0].emit({ type: "call", call: 3, method: "http.request", args: [{}] });
    workers[0].emit({ type: "call", call: 4, method: "eval", args: [] });
    await flush();
    const results = workers[0].sent.filter((message) => message.op === "result");
    expect(results.find((result) => result.call === 1)).toEqual({ op: "result", call: 1, ok: true, value: "handled storage.get" });
    expect(results.filter((result) => !result.ok).map((result) => result.call).sort()).toEqual([2, 3, 4]);
    expect(hooks.handle).toHaveBeenCalledTimes(1);
  });

  it("refuses every call once no command is running", async () => {
    const { host, hooks, workers } = setup();
    const run = host.run("p", "go", {});
    await flush();
    workers[0].emit({ type: "ready", commands: [] });
    await flush();
    workers[0].emit({ type: "done", run: (lastOf(workers[0], "run") as { run: number }).run });
    await run;
    workers[0].emit({ type: "call", call: 9, method: "ui.message", args: ["late"] });
    workers[0].emit({ type: "call", call: 10, method: "ui.bar", args: ["key", null] });
    workers[0].emit({ type: "call", call: 11, method: "document.content", args: ["key"] });
    workers[0].emit({ type: "call", call: 12, method: "http.request", args: [{ url: "https://api.example.com/" }] });
    workers[0].emit({ type: "call", call: 13, method: "openExternal", args: ["https://api.example.com/"] });
    workers[0].emit({ type: "call", call: 14, method: "storage.get", args: ["a"] });
    await flush();
    expect(workers[0].sent.filter((message) => message.op === "result").map((result) => result.ok)).toEqual([false, false, false, false, false, false]);
    expect(hooks.handle).not.toHaveBeenCalled();
  });

  it("stops a command that runs past the limit without turning the plugin off", async () => {
    const { host, hooks, workers } = setup();
    const run = host.run("p", "go", {});
    const failed = run.catch((error: Error) => error.message);
    await flush();
    workers[0].emit({ type: "ready", commands: [] });
    await vi.advanceTimersByTimeAsync(RUN_LIMIT_MS - 1000);
    expect(workers[0].terminated).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await failed).toBe(RUN_LIMIT_MESSAGE);
    expect(workers[0].terminated).toBe(true);
    expect(hooks.stuck).not.toHaveBeenCalled();
    expect(host.started("p")).toBe(false);
  });

  it("doesn't count time a prompt spends waiting on the person", async () => {
    let answer: (value: unknown) => void = () => undefined;
    const { host, workers } = setup({ handle: () => new Promise((resolve) => (answer = resolve)) });
    const failed = host.run("p", "go", {}).catch((error: Error) => error.message);
    await flush();
    workers[0].emit({ type: "ready", commands: [] });
    await flush();
    workers[0].emit({ type: "call", call: 1, method: "ui.form", args: [{}] });
    await vi.advanceTimersByTimeAsync(RUN_LIMIT_MS * 3);
    expect(workers[0].terminated).toBe(false);
    answer({});
    await vi.advanceTimersByTimeAsync(RUN_LIMIT_MS - 1000);
    expect(workers[0].terminated).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await failed).toBe(RUN_LIMIT_MESSAGE);
  });

  it("doesn't let prompts that end at once push the limit back", async () => {
    const { host, workers } = setup({ handle: async () => Promise.reject(new Error("no")) });
    const failed = host.run("p", "go", {}).catch((error: Error) => error.message);
    await flush();
    workers[0].emit({ type: "ready", commands: [] });
    for (let minute = 1; minute < 10; minute += 1) {
      await vi.advanceTimersByTimeAsync(60_000);
      workers[0].emit({ type: "call", call: minute, method: "ui.form", args: [{}] });
    }
    expect(workers[0].terminated).toBe(false);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await failed).toBe(RUN_LIMIT_MESSAGE);
  });

  it("answers only so many prompts while commands run", async () => {
    const { host, hooks, workers } = setup();
    void host.run("p", "go", {}).catch(() => undefined);
    await flush();
    workers[0].emit({ type: "ready", commands: [] });
    await flush();
    for (let call = 1; call <= MAX_PROMPTS + 1; call += 1) {
      workers[0].emit({ type: "call", call, method: "ui.message", args: ["hi"] });
    }
    await flush();
    expect(hooks.handle).toHaveBeenCalledTimes(MAX_PROMPTS);
    expect(workers[0].sent).toContainEqual({ op: "result", call: MAX_PROMPTS + 1, ok: false, error: PROMPT_LIMIT_MESSAGE });
  });

  it("rejects the run and logs when the command throws", async () => {
    const { host, hooks, workers } = setup();
    const run = host.run("p", "go", {});
    await flush();
    workers[0].emit({ type: "ready", commands: [] });
    await flush();
    workers[0].emit({ type: "done", run: (lastOf(workers[0], "run") as { run: number }).run, error: "Error: boom\n    at main.js:3" });
    await expect(run).rejects.toThrow("boom");
    expect(hooks.log).toHaveBeenCalledWith("p", "error", expect.stringContaining("main.js:3"));
    expect(hooks.stuck).not.toHaveBeenCalled();
    expect(host.started("p")).toBe(true);
  });

  it("fails the run when the plugin can't start", async () => {
    const { host, workers } = setup();
    const run = host.run("p", "go", {});
    await flush();
    workers[0].emit({ type: "failed", message: "SyntaxError: nope" });
    await expect(run).rejects.toThrow("SyntaxError");
    expect(workers[0].terminated).toBe(true);
    expect(host.started("p")).toBe(false);
  });

  it("turns off a plugin whose command was interrupted", async () => {
    const { host, hooks, workers } = setup();
    const run = host.run("p", "go", {});
    await flush();
    workers[0].emit({ type: "ready", commands: [] });
    await flush();
    workers[0].emit({ type: "done", run: (lastOf(workers[0], "run") as { run: number }).run, error: STUCK_MESSAGE });
    await expect(run).rejects.toThrow(STUCK_MESSAGE);
    expect(hooks.stuck).toHaveBeenCalledWith("p");
    expect(workers[0].terminated).toBe(true);
  });

  it("turns off a plugin that never finishes starting", async () => {
    const { host, hooks, workers } = setup();
    const run = expect(host.run("p", "go", {})).rejects.toThrow();
    await flush();
    workers[0].emit({ type: "failed", message: STUCK_MESSAGE });
    await run;
    expect(workers[0].terminated).toBe(true);
    expect(hooks.stuck).toHaveBeenCalledWith("p");
  });

  it("terminates a worker that stops answering pings", async () => {
    const { host, hooks, workers } = setup();
    const run = host.run("p", "go", {});
    run.catch(() => undefined);
    await flush();
    workers[0].emit({ type: "ready", commands: [] });
    await vi.advanceTimersByTimeAsync(PING_MS * 3);
    expect(workers[0].terminated).toBe(false);
    workers[0].answersPings = false;
    await vi.advanceTimersByTimeAsync(PING_MS * (MISSED_PINGS + 1));
    expect(workers[0].terminated).toBe(true);
    expect(hooks.stuck).toHaveBeenCalledTimes(1);
    await expect(run).rejects.toThrow(STUCK_MESSAGE);
    const again = host.run("p", "go", {});
    again.catch(() => undefined);
    await flush();
    expect(workers).toHaveLength(2);
    host.stopAll();
  });

  it("stops quietly and drops late answers", async () => {
    const { host, hooks, workers } = setup({ handle: () => new Promise((resolve) => setTimeout(() => resolve("late"), 1000)) });
    const run = host.run("p", "go", {});
    run.catch(() => undefined);
    await flush();
    workers[0].emit({ type: "ready", commands: [] });
    await flush();
    workers[0].emit({ type: "call", call: 1, method: "storage.get", args: ["a"] });
    host.stop("p");
    await vi.advanceTimersByTimeAsync(2000);
    expect(workers[0].sent.some((message) => message.op === "result")).toBe(false);
    expect(hooks.stuck).not.toHaveBeenCalled();
    await expect(run).rejects.toThrow("stopped");
  });
});

describe("shownError", () => {
  it("keeps only a plugin error's own message for people", () => {
    expect(shownError("Refusal: This document has no file yet.\n    at Refusal (main.js:95:12)\n    at open (main.js:522:26)")).toBe("This document has no file yet.");
    expect(shownError("TypeError: x is not a function\n    at run (main.js:3:1)")).toBe("x is not a function");
  });

  it("leaves Clumsy's own messages alone", () => {
    expect(shownError(STUCK_MESSAGE)).toBe(STUCK_MESSAGE);
    expect(shownError("Sign-in was cancelled.")).toBe("Sign-in was cancelled.");
    expect(shownError("The sign-in page refused: no access")).toBe("The sign-in page refused: no access");
  });
});
