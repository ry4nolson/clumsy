export const MAX_OPENED = 3;
export const MAX_SOURCE_OPENS = 10;
export const MAX_MESSAGE = 4000;
export const MAX_ACTION = 40;

const HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/g;

export const plainText = (value: unknown, limit: number) => String(value ?? "").replace(HIDDEN, "").slice(0, limit);

type Scope = { documents: Map<string, { tabId: string; runs: number }>; opened: number; tabs: number };

export function createRunScope() {
  const scopes = new Map<string, Scope>();
  const pending = new Map<string, Set<Promise<unknown>>>();
  const kinds = new Map<string, { links: number; others: number }>();
  const waiting = new Map<string, Array<() => void>>();
  const busy = (pluginId: string) => {
    const counts = kinds.get(pluginId);
    return !!counts && counts.links + counts.others > 0;
  };
  const scopeOf = (pluginId: string) => {
    const scope = scopes.get(pluginId) ?? { documents: new Map(), opened: 0, tabs: 0 };
    scopes.set(pluginId, scope);
    return scope;
  };
  return {
    enter(pluginId: string, key: string | null, tabId: string) {
      if (key === null) {
        return () => undefined;
      }
      const { documents } = scopeOf(pluginId);
      const held = documents.get(key);
      const entry = held && held.tabId === tabId ? held : { tabId, runs: 0 };
      entry.runs += 1;
      documents.set(key, entry);
      let left = false;
      return () => {
        if (left) {
          return;
        }
        left = true;
        entry.runs -= 1;
        if (entry.runs <= 0 && documents.get(key) === entry) {
          documents.delete(key);
        }
      };
    },
    tabOf: (pluginId: string, key: unknown) => (typeof key === "string" ? (scopes.get(pluginId)?.documents.get(key)?.tabId ?? null) : null),
    mayOpen(pluginId: string) {
      const scope = scopeOf(pluginId);
      scope.opened += 1;
      return scope.opened <= MAX_OPENED;
    },
    mayOpenTab(pluginId: string) {
      const scope = scopeOf(pluginId);
      scope.tabs += 1;
      return scope.tabs <= MAX_SOURCE_OPENS;
    },
    idle(pluginId: string) {
      const scope = scopes.get(pluginId);
      if (scope) {
        scope.opened = 0;
        scope.tabs = 0;
      }
    },
    begin(pluginId: string, link: boolean) {
      const counts = kinds.get(pluginId) ?? { links: 0, others: 0 };
      kinds.set(pluginId, counts);
      const field = link ? "links" : "others";
      counts[field] += 1;
      let left = false;
      return () => {
        if (!left) {
          left = true;
          counts[field] -= 1;
          if (!busy(pluginId)) {
            const resolve = waiting.get(pluginId) ?? [];
            waiting.delete(pluginId);
            resolve.forEach((done) => done());
          }
        }
      };
    },
    linkOnly: (pluginId: string) => {
      const counts = kinds.get(pluginId);
      return !!counts && counts.links > 0 && counts.others === 0;
    },
    linking: (pluginId: string) => (kinds.get(pluginId)?.links ?? 0) > 0,
    busy,
    async whenIdle(pluginId: string) {
      while (busy(pluginId)) {
        await new Promise<void>((resolve) => waiting.set(pluginId, [...(waiting.get(pluginId) ?? []), resolve]));
      }
    },
    forget: (pluginId: string) => void scopes.delete(pluginId),
    track<T>(pluginId: string, work: Promise<T>) {
      const calls = pending.get(pluginId) ?? new Set();
      pending.set(pluginId, calls);
      calls.add(work);
      const finished = () => void calls.delete(work);
      work.then(finished, finished);
      return work;
    },
    async settled(pluginId: string) {
      while (pending.get(pluginId)?.size) {
        await Promise.allSettled([...(pending.get(pluginId) ?? [])]);
      }
    },
  };
}
