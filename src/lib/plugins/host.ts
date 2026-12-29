import type { PluginWorkerMessage, PluginWorkerRequest } from "./workerMain";
import { type PluginGrant, MAX_PROMPTS, PROMPT_LIMIT_MESSAGE, refusal, RUN_LIMIT_MESSAGE, RUN_LIMIT_MS, STUCK_MESSAGE, waitsOnPerson } from "./hostApi";
import type { LogLevel, SandboxSource } from "./sandbox";

export const PING_MS = 2000;
export const MISSED_PINGS = 4;

export type WorkerLike = {
  postMessage: (message: PluginWorkerRequest) => void;
  terminate: () => void;
  onmessage: ((event: { data: PluginWorkerMessage }) => void) | null;
  onerror: ((event: unknown) => void) | null;
};

export type PluginHostHooks = {
  spawn: () => WorkerLike;
  source: (pluginId: string) => Promise<string>;
  grant: (pluginId: string) => PluginGrant | null;
  handle: (pluginId: string, method: string, args: unknown[]) => Promise<unknown>;
  log: (pluginId: string, level: LogLevel, text: string) => void;
  idle: (pluginId: string) => void;
  stuck: (pluginId: string) => void;
};

type Session = {
  worker: WorkerLike;
  ready: Promise<SandboxSource[]>;
  runs: Map<number, { resolve: (value: unknown) => void; reject: (reason: Error) => void }>;
  fail: (reason: Error) => void;
  missed: number;
  timer: ReturnType<typeof setInterval>;
  prompts: number;
  asked: number;
  left: number;
  since: number;
  limit?: ReturnType<typeof setTimeout>;
};

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function createPluginHost(hooks: PluginHostHooks) {
  const sessions = new Map<string, Session>();
  let nextRun = 0;

  const stop = (pluginId: string, reason = "The plugin was stopped.") => {
    const session = sessions.get(pluginId);
    if (!session) {
      return;
    }
    sessions.delete(pluginId);
    clearInterval(session.timer);
    clearTimeout(session.limit);
    session.worker.onmessage = null;
    session.worker.terminate();
    const error = new Error(reason);
    session.fail(error);
    for (const run of session.runs.values()) {
      run.reject(error);
    }
    hooks.idle(pluginId);
  };

  const giveUp = (pluginId: string) => {
    stop(pluginId, STUCK_MESSAGE);
    hooks.stuck(pluginId);
  };

  const rearm = (pluginId: string, session: Session) => {
    if (session.limit !== undefined) {
      clearTimeout(session.limit);
      session.limit = undefined;
      session.left -= Date.now() - session.since;
    }
    if (!session.runs.size) {
      session.left = RUN_LIMIT_MS;
      session.asked = 0;
    } else if (!session.prompts && sessions.get(pluginId) === session) {
      session.since = Date.now();
      session.limit = setTimeout(() => stop(pluginId, RUN_LIMIT_MESSAGE), Math.max(0, session.left));
    }
  };

  const waited = async (pluginId: string, session: Session, work: () => Promise<unknown>) => {
    session.prompts += 1;
    rearm(pluginId, session);
    try {
      return await work();
    } finally {
      session.prompts -= 1;
      rearm(pluginId, session);
    }
  };

  const answer = async (pluginId: string, session: Session, call: number, method: string, args: unknown[]) => {
    const reply = (message: PluginWorkerRequest) => {
      if (sessions.get(pluginId) === session) {
        session.worker.postMessage(message);
      }
    };
    const prompt = waitsOnPerson(method);
    try {
      const grant = hooks.grant(pluginId);
      const refused = grant ? refusal(method, grant, session.runs.size > 0) : "This plugin is turned off.";
      if (refused) {
        throw new Error(refused);
      }
      if (prompt && ++session.asked > MAX_PROMPTS) {
        throw new Error(PROMPT_LIMIT_MESSAGE);
      }
      const value = prompt ? await waited(pluginId, session, () => hooks.handle(pluginId, method, args)) : await hooks.handle(pluginId, method, args);
      reply({ op: "result", call, ok: true, value: value ?? null });
    } catch (error) {
      reply({ op: "result", call, ok: false, error: messageOf(error) });
    }
  };

  const begin = (pluginId: string) => {
    const worker = hooks.spawn();
    let started: (sources: SandboxSource[]) => void = () => undefined;
    let fail: (reason: Error) => void = () => undefined;
    const ready = new Promise<SandboxSource[]>((resolve, reject) => {
      started = resolve;
      fail = reject;
    });
    ready.catch(() => undefined);
    const session: Session = {
      worker,
      ready,
      runs: new Map(),
      fail,
      missed: 0,
      prompts: 0,
      asked: 0,
      left: RUN_LIMIT_MS,
      since: 0,
      timer: setInterval(() => {
        if (session.missed >= MISSED_PINGS) {
          giveUp(pluginId);
          return;
        }
        session.missed += 1;
        worker.postMessage({ op: "ping" });
      }, PING_MS),
    };
    sessions.set(pluginId, session);
    worker.onmessage = ({ data }) => {
      session.missed = 0;
      if (data.type === "ready") {
        started(data.sources ?? []);
      } else if (data.type === "failed") {
        hooks.log(pluginId, "error", data.message);
        if (data.message === STUCK_MESSAGE) {
          giveUp(pluginId);
        } else {
          stop(pluginId, data.message);
        }
      } else if (data.type === "log") {
        hooks.log(pluginId, data.level, data.text);
      } else if (data.type === "call") {
        void answer(pluginId, session, data.call, data.method, data.args);
      } else if (data.type === "done") {
        const run = session.runs.get(data.run);
        session.runs.delete(data.run);
        if (data.error === undefined) {
          run?.resolve(data.value ?? null);
        } else {
          run?.reject(new Error(data.error));
        }
        rearm(pluginId, session);
        if (!session.runs.size) {
          hooks.idle(pluginId);
        }
      }
    };
    worker.onerror = () => stop(pluginId, "The plugin's worker failed to start.");
    hooks.source(pluginId).then(
      (source) => {
        if (sessions.get(pluginId) === session) {
          worker.postMessage({ op: "start", source });
        }
      },
      (error: unknown) => stop(pluginId, messageOf(error)),
    );
    return session;
  };

  const invoke = async (pluginId: string, message: (run: number) => PluginWorkerRequest) => {
    const session = sessions.get(pluginId) ?? begin(pluginId);
    const id = ++nextRun;
    const finished = new Promise<unknown>((resolve, reject) => session.runs.set(id, { resolve, reject }));
    finished.catch(() => undefined);
    rearm(pluginId, session);
    try {
      await session.ready;
      if (sessions.get(pluginId) === session) {
        session.worker.postMessage(message(id));
      }
      return await finished;
    } catch (error) {
      session.runs.delete(id);
      rearm(pluginId, session);
      hooks.log(pluginId, "error", messageOf(error));
      if (messageOf(error) === STUCK_MESSAGE && sessions.get(pluginId) === session) {
        giveUp(pluginId);
      }
      throw error;
    }
  };

  return {
    run: (pluginId: string, command: string, context: unknown) => invoke(pluginId, (run) => ({ op: "run", run, command, context })).then(() => undefined),
    link: (pluginId: string, request: unknown) => invoke(pluginId, (run) => ({ op: "link", run, request })).then(() => undefined),
    ask: (pluginId: string, source: string, method: string, request: unknown) => invoke(pluginId, (run) => ({ op: "ask", run, source, method, request })),
    sources: (pluginId: string) => (sessions.get(pluginId) ?? begin(pluginId)).ready,
    stop,
    stopAll: () => [...sessions.keys()].forEach((pluginId) => stop(pluginId)),
    running: (pluginId: string) => sessions.get(pluginId)?.runs.size ?? 0,
    started: (pluginId: string) => sessions.has(pluginId),
  };
}

export type PluginHost = ReturnType<typeof createPluginHost>;
