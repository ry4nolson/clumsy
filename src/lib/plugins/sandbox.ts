import baseVariant from "@jitl/quickjs-wasmfile-release-sync";
import { newQuickJSWASMModuleFromVariant, newVariant, type QuickJSContext, type QuickJSHandle, type QuickJSWASMModule } from "quickjs-emscripten-core";
import { bootstrapSource } from "./bootstrap";
import { STUCK_MESSAGE } from "./hostApi";

export const MAX_CALL_TEXT = 4 * 1024 * 1024;

export type LogLevel = "log" | "info" | "warn" | "error";

export type SandboxHost = {
  call: (method: string, args: unknown[]) => Promise<unknown>;
  log: (level: LogLevel, text: string) => void;
  randomId: () => string;
};

export type SandboxOptions = { wasmLocation?: string; memoryBytes?: number; stackBytes?: number; sliceMs?: number };

export type SandboxSource = { id: string; save: boolean };

export type Sandbox = {
  commands: () => string[];
  sources: () => SandboxSource[];
  surface: () => string[];
  run: (command: string, context: unknown) => Promise<void>;
  ask: (source: string, method: string, request: unknown) => Promise<unknown>;
  link: (request: unknown) => Promise<void>;
  dispose: () => void;
};

export const MEMORY_LIMIT = 64 * 1024 * 1024;
export const STACK_LIMIT = 1024 * 1024;
export const SLICE_MS = 5000;

const modules = new Map<string, Promise<QuickJSWASMModule>>();

function loadModule(wasmLocation = "") {
  const loaded = modules.get(wasmLocation) ?? newQuickJSWASMModuleFromVariant(wasmLocation ? newVariant(baseVariant, { wasmLocation }) : baseVariant);
  modules.set(wasmLocation, loaded);
  return loaded;
}

type Dumped = { name?: unknown; message?: unknown; stack?: unknown };

export function describeError(dumped: unknown) {
  if (typeof dumped !== "object" || dumped === null) {
    return String(dumped);
  }
  const { name, message, stack } = dumped as Dumped;
  if (name === "InternalError" && message === "interrupted") {
    return STUCK_MESSAGE;
  }
  if (name === "InternalError" && message === "out of memory") {
    return "The plugin used more memory than a plugin may, so Clumsy stopped it.";
  }
  const head = `${typeof name === "string" && name ? name : "Error"}: ${typeof message === "string" ? message : ""}`.trim();
  const trace = typeof stack === "string" ? stack.split("\n").map((line) => line.trim()).filter((line) => line && !line.includes("clumsy:bootstrap")).join("\n    ") : "";
  return trace ? `${head}\n    ${trace}` : head;
}

export async function createSandbox(source: string, host: SandboxHost, options: SandboxOptions = {}): Promise<Sandbox> {
  const module = await loadModule(options.wasmLocation);
  const runtime = module.newRuntime();
  runtime.setMemoryLimit(options.memoryBytes ?? MEMORY_LIMIT);
  runtime.setMaxStackSize(options.stackBytes ?? STACK_LIMIT);
  const sliceMs = options.sliceMs ?? SLICE_MS;
  let deadline = Infinity;
  runtime.setInterruptHandler(() => Date.now() > deadline);
  const vm: QuickJSContext = runtime.newContext();
  let alive = true;
  const waiting = new Set<(reason: Error) => void>();

  const slice = <T>(work: () => T): T => {
    deadline = Date.now() + sliceMs;
    try {
      return work();
    } finally {
      deadline = Infinity;
    }
  };

  const failed = (handle: QuickJSHandle) => {
    let dumped: unknown;
    try {
      dumped = vm.dump(handle);
    } catch {
      dumped = { name: "InternalError", message: "out of memory" };
    }
    handle.dispose();
    return new Error(describeError(dumped));
  };

  const drain = () => {
    if (!alive) {
      return;
    }
    const result = slice(() => runtime.executePendingJobs());
    if (result.error) {
      const error = failed(result.error);
      host.log("error", error.message);
      for (const reject of [...waiting]) {
        reject(error);
      }
    }
  };

  const hostCall = vm.newFunction("host", (methodHandle, argsHandle) => {
    const method = vm.getString(methodHandle);
    const json = vm.getString(argsHandle);
    const deferred = vm.newPromise();
    Promise.resolve()
      .then(() => {
        if (json.length > MAX_CALL_TEXT) {
          throw new Error("That call carries too much data.");
        }
        return host.call(method, JSON.parse(json) as unknown[]);
      })
      .then(
        (value) => {
          if (alive) {
            vm.newString(JSON.stringify(value ?? null)).consume((text) => deferred.resolve(text));
          }
        },
        (reason: unknown) => {
          if (alive) {
            vm.newError(reason instanceof Error ? reason.message : String(reason)).consume((error) => deferred.reject(error));
          }
        },
      )
      .finally(drain);
    return deferred.handle;
  });
  const randomId = vm.newFunction("randomId", () => vm.newString(host.randomId()));
  const log = vm.newFunction("log", (levelHandle, textHandle) => {
    const level = vm.getString(levelHandle);
    host.log(level === "warn" || level === "error" || level === "info" ? level : "log", vm.getString(textHandle));
  });

  const built = vm.evalCode(bootstrapSource, "clumsy:bootstrap");
  const api = vm.unwrapResult(built).consume((bootstrap) => vm.unwrapResult(vm.callFunction(bootstrap, vm.undefined, hostCall, randomId, log)));
  hostCall.dispose();
  randomId.dispose();
  log.dispose();
  const member = (name: string) => vm.getProp(api, name);

  const text = <T = string[]>(name: string) => {
    const result = member(name).consume((fn) => vm.callFunction(fn, vm.undefined));
    return JSON.parse(vm.unwrapResult(result).consume((handle) => vm.getString(handle))) as T;
  };

  const invoke = async (name: string, texts: string[]) => {
    const started = slice(() => {
      const args = texts.map((value) => vm.newString(value));
      const result = member(name).consume((fn) => vm.callFunction(fn, vm.undefined, ...args));
      args.forEach((handle) => handle.dispose());
      return result;
    });
    if (started.error) {
      throw failed(started.error);
    }
    let stop: (reason: Error) => void = () => undefined;
    const stopped = new Promise<never>((_, reject) => {
      stop = reject;
    });
    waiting.add(stop);
    try {
      const settled = started.value.consume((promise) => vm.resolvePromise(promise));
      drain();
      const outcome = await Promise.race([settled, stopped]);
      if (outcome.error) {
        throw failed(outcome.error);
      }
      return outcome.value.consume((handle) => (vm.typeof(handle) === "string" ? vm.getString(handle) : null));
    } finally {
      waiting.delete(stop);
    }
  };

  const loaded = slice(() => vm.evalCode(source, "main.js"));
  if (loaded.error) {
    const error = failed(loaded.error);
    api.dispose();
    throw error;
  }
  loaded.value.dispose();
  drain();

  return {
    commands: () => text("commands"),
    sources: () => text<SandboxSource[]>("sources"),
    surface: () => text("surface"),
    async run(command, context) {
      await invoke("run", [command, JSON.stringify(context)]);
    },
    async link(request) {
      await invoke("link", [JSON.stringify(request ?? null)]);
    },
    async ask(source, method, request) {
      const answer = await invoke("ask", [source, method, JSON.stringify(request ?? null)]);
      if (answer !== null && answer.length > MAX_CALL_TEXT) {
        throw new Error("That answer carries too much data.");
      }
      return answer === null ? null : (JSON.parse(answer) as unknown);
    },
    dispose() {
      alive = false;
      try {
        api.dispose();
        vm.dispose();
        runtime.dispose();
      } catch {
        return;
      }
    },
  };
}
