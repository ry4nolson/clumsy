import wasmUrl from "@jitl/quickjs-wasmfile-release-sync/wasm?url";
import { waitTime } from "./hostApi";
import { createLogLimiter } from "./logLimit";
import { createSandbox, type LogLevel, type Sandbox } from "./sandbox";

export type PluginWorkerRequest =
  | { op: "start"; source: string }
  | { op: "run"; run: number; command: string; context: unknown }
  | { op: "result"; call: number; ok: true; value: unknown }
  | { op: "result"; call: number; ok: false; error: string }
  | { op: "ping" };

export type PluginWorkerMessage =
  | { type: "ready"; commands: string[] }
  | { type: "failed"; message: string }
  | { type: "call"; call: number; method: string; args: unknown[] }
  | { type: "done"; run: number; error?: string }
  | { type: "log"; level: LogLevel; text: string }
  | { type: "pong" };

const scope = self as unknown as { postMessage: (message: PluginWorkerMessage) => void };
const post = (message: PluginWorkerMessage) => scope.postMessage(message);
const calls = new Map<number, { resolve: (value: unknown) => void; reject: (reason: Error) => void }>();
let nextCall = 0;
let sandbox: Sandbox | null = null;

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

function callHost(method: string, args: unknown[]) {
  if (method === "wait") {
    return new Promise<null>((resolve) => setTimeout(() => resolve(null), waitTime(args[0])));
  }
  return new Promise<unknown>((resolve, reject) => {
    const call = ++nextCall;
    calls.set(call, { resolve, reject });
    post({ type: "call", call, method, args });
  });
}

async function start(source: string) {
  try {
    sandbox = await createSandbox(source, { call: callHost, log: createLogLimiter((level, text) => post({ type: "log", level, text })), randomId: () => crypto.randomUUID() }, { wasmLocation: wasmUrl });
    post({ type: "ready", commands: sandbox.commands() });
  } catch (error) {
    post({ type: "failed", message: messageOf(error) });
  }
}

async function run(id: number, command: string, context: unknown) {
  try {
    if (!sandbox) {
      throw new Error("The plugin hasn't started.");
    }
    await sandbox.run(command, context);
    post({ type: "done", run: id });
  } catch (error) {
    post({ type: "done", run: id, error: messageOf(error) });
  }
}

export function receive(data: PluginWorkerRequest) {
  if (data.op === "ping") {
    post({ type: "pong" });
  } else if (data.op === "start") {
    void start(data.source);
  } else if (data.op === "run") {
    void run(data.run, data.command, data.context);
  } else {
    const waiting = calls.get(data.call);
    calls.delete(data.call);
    if (data.ok) {
      waiting?.resolve(data.value);
    } else {
      waiting?.reject(new Error(data.error));
    }
  }
}
