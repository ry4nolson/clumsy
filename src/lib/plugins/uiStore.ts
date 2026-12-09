import type { FormSpec, FormValues } from "./form";
import type { PluginCommand } from "./registry";
import { MAX_ACTION, plainText } from "./runScope";
import { MAX_LOG_TEXT } from "./logLimit";
import type { LogLevel } from "./sandbox";

export type PluginBarSpec = { plugin: string; text: string; actions: Array<{ title: string; command: string }> };
export type LogLine = { level: LogLevel; text: string; at: number };
export type FormRequest = { pluginId: string; pluginName: string; spec: FormSpec; answer: (values: FormValues | null) => void };
export type ProgressItem = { id: string; pluginId: string; label: string; cancel?: () => void };

export type PluginUiState = {
  bars: Record<string, Record<string, PluginBarSpec>>;
  logs: Record<string, LogLine[]>;
  progress: ProgressItem[];
  forms: FormRequest[];
};

export const MAX_LOG_LINES = 200;
export const PLUGIN_COMMAND_EVENT = "clumsy-plugin-command";
export type PluginCommandDetail = { pluginId: string; command: string; tabId: string };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

export const MAX_PROGRESS = 5;

export function cleanBar(value: unknown, plugin: string, commands: string[]): PluginBarSpec | null {
  if (!isRecord(value) || typeof value.text !== "string" || !plainText(value.text, 200).trim()) {
    return null;
  }
  const actions = (Array.isArray(value.actions) ? value.actions : [])
    .filter(isRecord)
    .filter((action) => typeof action.title === "string" && plainText(action.title, MAX_ACTION).trim() && typeof action.command === "string" && commands.includes(action.command))
    .slice(0, 3)
    .map((action) => ({ title: plainText(action.title, MAX_ACTION), command: action.command as string }));
  return { plugin, text: plainText(value.text, 200), actions };
}

export function withBar(bars: PluginUiState["bars"], tabId: string, pluginId: string, bar: PluginBarSpec | null) {
  const { [pluginId]: _removed, ...others } = bars[tabId] ?? {};
  const forTab = bar ? { ...others, [pluginId]: bar } : others;
  const { [tabId]: _tab, ...rest } = bars;
  return Object.keys(forTab).length ? { ...rest, [tabId]: forTab } : rest;
}

export const withoutPlugin = (bars: PluginUiState["bars"], pluginId: string) => Object.keys(bars).reduce((next, tabId) => withBar(next, tabId, pluginId, null), bars);

export const withLog = (lines: LogLine[] | undefined, line: LogLine) => [...(lines ?? []), line].slice(-MAX_LOG_LINES);

export function withProgress(progress: ProgressItem[], item: ProgressItem) {
  const next = [...progress.filter((other) => other.id !== item.id || other.pluginId !== item.pluginId), item];
  const extra = next.filter((other) => other.pluginId === item.pluginId).slice(0, -MAX_PROGRESS);
  return next.filter((other) => !extra.includes(other));
}

export function createPluginUi() {
  let state: PluginUiState = { bars: {}, logs: {}, progress: [], forms: [] };
  const listeners = new Set<() => void>();
  const set = (next: Partial<PluginUiState>) => {
    state = { ...state, ...next };
    listeners.forEach((listener) => listener());
  };
  return {
    getState: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    setBar: (tabId: string, pluginId: string, bar: PluginBarSpec | null) => set({ bars: withBar(state.bars, tabId, pluginId, bar) }),
    log: (pluginId: string, level: LogLevel, text: string) => set({ logs: { ...state.logs, [pluginId]: withLog(state.logs[pluginId], { level, text: text.slice(0, MAX_LOG_TEXT), at: Date.now() }) } }),
    clearLog: (pluginId: string) => set({ logs: { ...state.logs, [pluginId]: [] } }),
    startProgress: (item: ProgressItem) => set({ progress: withProgress(state.progress, item) }),
    endProgress: (pluginId: string, id?: string) => set({ progress: state.progress.filter((item) => item.pluginId !== pluginId || (id !== undefined && item.id !== id)) }),
    askForm: (pluginId: string, pluginName: string, spec: FormSpec) =>
      new Promise<FormValues | null>((resolve) => {
        const request: FormRequest = {
          pluginId,
          pluginName,
          spec,
          answer: (values) => {
            set({ forms: state.forms.filter((other) => other !== request) });
            resolve(values);
          },
        };
        set({ forms: [...state.forms, request] });
      }),
    forget: (pluginId: string) => {
      state.forms.filter((request) => request.pluginId === pluginId).forEach((request) => request.answer(null));
      set({ bars: withoutPlugin(state.bars, pluginId), progress: state.progress.filter((item) => item.pluginId !== pluginId) });
    },
  };
}

export type PluginUi = ReturnType<typeof createPluginUi>;

export const pluginUi = createPluginUi();

let listedCommands: PluginCommand[] = [];

export const setListedCommands = (commands: PluginCommand[]) => {
  listedCommands = commands;
};

export const listedPluginCommands = () => listedCommands;
