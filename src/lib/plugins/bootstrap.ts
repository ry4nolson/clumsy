export const bootstrapSource = `(function (host, hostRandomId, hostLog) {
  "use strict";
  const call = (method, ...args) => host(method, JSON.stringify(args)).then((text) => JSON.parse(text));
  const quiet = (method, ...args) => call(method, ...args).then(() => undefined);
  const handlers = new Map();
  const sources = new Map();
  let linkHandler = null;
  let progressCount = 0;

  const show = (value) => {
    if (typeof value === "string") return value;
    if (value instanceof Error) return value.stack ? String(value) + "\\n" + value.stack : String(value);
    try {
      const text = JSON.stringify(value);
      return text === undefined ? String(value) : text;
    } catch (error) {
      return String(value);
    }
  };
  const logger = (level) => (...values) => hostLog(level, values.map(show).join(" "));
  const report = (error) => hostLog("error", show(error));

  const response = (raw) => Object.freeze({
    status: raw.status,
    headers: Object.freeze(raw.headers),
    text: () => raw.body,
    json: () => JSON.parse(raw.body),
    ...(raw.content ? { content: Object.freeze(raw.content) } : {}),
  });

  const clumsy = {
    commands: {
      register(id, run) {
        if (typeof id !== "string" || typeof run !== "function") {
          throw new TypeError("clumsy.commands.register takes a command id and a function");
        }
        handlers.set(id, run);
      },
    },
    document: {
      content: (key) => call("document.content", key),
      fingerprint: (key) => call("document.fingerprint", key),
    },
    wait: (ms) => quiet("wait", ms),
    randomId: () => hostRandomId(),
    http: {
      request: (options) => call("http.request", options).then(response),
    },
    auth: {
      status: () => call("auth.status"),
      signIn: () => quiet("auth.signIn"),
      signOut: () => quiet("auth.signOut"),
    },
    ui: {
      message: (text) => quiet("ui.message", text),
      confirm: (text, action) => call("ui.confirm", text, action),
      form: (spec) => call("ui.form", spec),
      progress(label) {
        const id = "progress-" + ++progressCount;
        const started = quiet("ui.progress", id, label);
        started.catch(report);
        let finished = false;
        return Object.freeze({
          done() {
            if (!finished) {
              finished = true;
              started.then(() => quiet("ui.progress.done", id)).catch(() => undefined);
            }
          },
        });
      },
      bar(key, bar) {
        quiet("ui.bar", key, bar === undefined ? null : bar).catch(report);
      },
    },
    storage: {
      get: (name) => call("storage.get", name),
      set: (name, value) => quiet("storage.set", name, value === undefined ? null : value),
    },
    openExternal: (url) => quiet("openExternal", url),
    sources: {
      register(id, source) {
        if (typeof id !== "string" || !source || typeof source.list !== "function" || typeof source.open !== "function") {
          throw new TypeError("clumsy.sources.register takes a source id and an object with list and open functions");
        }
        sources.set(id, { target: source, list: source.list, open: source.open, save: typeof source.save === "function" ? source.save : undefined });
      },
      open: (source, ref) => quiet("sources.open", source, ref),
    },
    links: {
      register(handler) {
        if (typeof handler !== "function") {
          throw new TypeError("clumsy.links.register takes a function");
        }
        linkHandler = handler;
      },
    },
  };

  const freeze = (value) => {
    for (const key of Object.keys(value)) {
      if (typeof value[key] === "object") freeze(value[key]);
    }
    return Object.freeze(value);
  };

  Object.defineProperty(globalThis, "clumsy", { value: freeze(clumsy), enumerable: true });
  Object.defineProperty(globalThis, "console", {
    value: Object.freeze({ log: logger("log"), info: logger("info"), debug: logger("log"), warn: logger("warn"), error: logger("error") }),
  });

  return {
    commands: () => JSON.stringify([...handlers.keys()]),
    sources: () => JSON.stringify([...sources].map(([id, source]) => ({ id, save: !!source.save }))),
    link: (requestText) => {
      if (!linkHandler) {
        return Promise.reject(new Error("This plugin didn't register a link handler."));
      }
      return new Promise((resolve) => resolve(linkHandler(JSON.parse(requestText)))).then(() => "null");
    },
    ask: (id, method, requestText) => {
      const source = sources.get(id);
      const handler = source && ["list", "open", "save"].includes(method) ? source[method] : undefined;
      if (!handler) {
        return Promise.reject(new Error("This plugin didn't register “" + method + "” for the source “" + id + "”."));
      }
      return new Promise((resolve) => resolve(handler.call(source.target, JSON.parse(requestText)))).then((value) => JSON.stringify(value === undefined ? null : value));
    },
    surface: () => {
      const names = [];
      const walk = (value, prefix) => {
        for (const key of Object.keys(value)) {
          if (typeof value[key] === "function") names.push(prefix + key);
          else walk(value[key], prefix + key + ".");
        }
      };
      walk(clumsy, "");
      return JSON.stringify(names.sort());
    },
    run: (id, contextText) => {
      const handler = handlers.get(id);
      if (!handler) {
        return Promise.reject(new Error("This plugin didn't register the command “" + id + "”."));
      }
      return new Promise((resolve) => resolve(handler(JSON.parse(contextText)))).then(() => undefined);
    },
  };
})`;
