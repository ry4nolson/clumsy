import { useEffect, useRef, useState } from "react";
import type { CommandId } from "../lib/commands";
import { hasMenuButton, onWindowFocused, ownsAppMenu } from "../lib/documentWindows";
import { installAppMenu, type AppMenu, type MenuState } from "../lib/menu";
import { canPrint, canSetDefaultApp, canSignDigitally, clearRecentFiles, hasAppMenu } from "../lib/platform";
import type { PluginCommandId, PluginMenuGroup, PluginMenuItem, TabKind } from "../lib/plugins/registry";
import type { RecentEntry } from "../lib/recent";

type AppMenuCallbacks = {
  onCommand: (id: CommandId) => void;
  onOpenRecent: (entry: RecentEntry) => void;
  onPluginCommand: (id: PluginCommandId) => void;
};

export type PluginMenu = { groups: PluginMenuGroup[]; kind: TabKind; sources: PluginMenuItem[] };

export function useAppMenu(callbacks: AppMenuCallbacks, state: MenuState, recentFiles: RecentEntry[] | null, plugins: PluginMenu) {
  const menuRef = useRef<AppMenu | null>(null);
  const [menuReady, setMenuReady] = useState(false);
  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;

  useEffect(() => {
    if (!hasAppMenu) {
      return;
    }
    let cancelled = false;
    installAppMenu({
      onCommand: (id) => callbacksRef.current.onCommand(id),
      onOpenRecent: (entry) => callbacksRef.current.onOpenRecent(entry),
      onClearRecent: () => clearRecentFiles(),
      onPluginCommand: (id) => callbacksRef.current.onPluginCommand(id),
      platform: { canPrint, canSignDigitally, canSetDefaultApp },
      popup: hasMenuButton,
      ownsAppMenu,
    })
      .then((menu) => {
        if (!cancelled) {
          menuRef.current = menu;
          setMenuReady(true);
        }
        return onWindowFocused(() => menuRef.current?.activate());
      })
      .catch((error: unknown) => console.error("Could not build the app menu", error));
    return () => {
      cancelled = true;
    };
  }, []);

  const stateKey = JSON.stringify(state);

  useEffect(() => {
    menuRef.current?.setState(JSON.parse(stateKey) as MenuState);
  }, [menuReady, stateKey]);

  useEffect(() => {
    if (recentFiles) {
      menuRef.current?.setRecent(recentFiles);
    }
  }, [menuReady, recentFiles]);

  const pluginsKey = JSON.stringify(plugins);

  useEffect(() => {
    const { groups, kind, sources } = JSON.parse(pluginsKey) as PluginMenu;
    menuRef.current?.setPlugins(groups, kind, sources);
  }, [menuReady, pluginsKey]);

  return (x: number, y: number) => void menuRef.current?.popup(x, y);
}
