import { useCallback, useRef, useState } from "react";
import type { QuickPickMode } from "../components/QuickPick";
import { themeOfCommand, type CommandId } from "../lib/commands";
import { pageJumpItem, pageJumpTarget, paletteItems, quickOpenItems, quickOpenTarget, rememberCommand, savedToolItems, savedToolTarget, type OpenTab, type PageTargets, type PaletteContext } from "../lib/quickPick";
import { isPluginCommandId } from "../lib/plugins/registry";
import { readToolChest } from "../lib/toolChest";
import type { RecentEntry } from "../lib/recent";
import type { ThemeChoice } from "../lib/themes";

type QuickPickSources = PaletteContext & {
  tabs: OpenTab[];
  recent: RecentEntry[];
  pages: PageTargets | null;
  onCommand: (id: CommandId) => void;
  onGoToPage: (page: number) => void;
  onShowTab: (tabId: string) => void;
  onOpenRecent: (entry: RecentEntry) => void;
  onArmTool?: (id: string) => void;
  pluginItems?: Array<{ id: string; label: string }>;
  onPluginCommand?: (id: string) => void;
  onPreviewTheme?: (choice: ThemeChoice | null) => void;
};

type Kind = "palette" | "quickOpen";

export function useQuickPick(sources: QuickPickSources) {
  const [mode, setMode] = useState<(QuickPickMode & { kind: Kind }) | null>(null);
  const sourcesRef = useRef(sources);
  sourcesRef.current = sources;
  const opened = useRef(0);
  const recentCommands = useRef<CommandId[]>([]);

  const toggle = useCallback((kind: Kind) => {
    if (document.querySelector("dialog[open]:not(.quick-pick)")) {
      return;
    }
    setMode((current) => {
      if (current?.kind === kind) {
        return null;
      }
      const latest = sourcesRef.current;
      const key = `${kind}-${++opened.current}`;
      const jump = (query: string) => (sourcesRef.current.pages ? pageJumpItem(query, sourcesRef.current.pages) : null);
      return kind === "palette"
        ? { kind, key, jump, placeholder: "Type a command, or : and a page", empty: "No matching commands", items: [...paletteItems(latest, recentCommands.current), ...(latest.pluginItems ?? []), ...(latest.hasDocument && latest.onArmTool ? savedToolItems(readToolChest().tools) : [])] }
        : { kind, key, jump, placeholder: "Search open and recent files", empty: "No matching files", items: quickOpenItems(latest.tabs, latest.recent) };
    });
  }, []);

  const close = useCallback(() => {
    sourcesRef.current.onPreviewTheme?.(null);
    setMode(null);
  }, []);

  const palette = mode?.kind === "palette";
  const highlight = useCallback((id: string | null) => sourcesRef.current.onPreviewTheme?.(palette && id ? themeOfCommand(id) : null), [palette]);

  const pick = useCallback(
    (id: string) => {
      const kind = mode?.kind;
      setMode(null);
      const latest = sourcesRef.current;
      const page = pageJumpTarget(id);
      if (!themeOfCommand(id)) {
        latest.onPreviewTheme?.(null);
      }
      if (page || id === "page:") {
        if (page) {
          latest.onGoToPage(page);
        }
        return;
      }
      const saved = savedToolTarget(id);
      if (kind === "palette" && saved) {
        latest.onArmTool?.(saved);
        return;
      }
      if (kind === "palette" && isPluginCommandId(id)) {
        latest.onPluginCommand?.(id);
        return;
      }
      if (kind === "palette") {
        recentCommands.current = rememberCommand(recentCommands.current, id as CommandId);
        latest.onCommand(id as CommandId);
        return;
      }
      const target = quickOpenTarget(id);
      if (target?.kind === "tab") {
        latest.onShowTab(target.tabId);
      } else if (target?.kind === "recent") {
        const entry = latest.recent.find((candidate) => candidate.path === target.path);
        if (entry) {
          latest.onOpenRecent(entry);
        }
      }
    },
    [mode],
  );

  return { mode, toggle, close, pick, highlight };
}
