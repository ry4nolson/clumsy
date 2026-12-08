import { Puzzle, X } from "lucide-react";
import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { PLUGIN_COMMAND_EVENT, type PluginCommandDetail, pluginUi } from "../lib/plugins/uiStore";
import "./Plugins.css";
import "./Signatures.css";

const runAction = (detail: PluginCommandDetail) => window.dispatchEvent(new CustomEvent(PLUGIN_COMMAND_EVENT, { detail }));

export function PluginBars({ tabId }: { tabId: string }) {
  const bars = useSyncExternalStore(pluginUi.subscribe, () => pluginUi.getState().bars[tabId]);
  const ref = useRef<HTMLDivElement>(null);
  const entries = Object.entries(bars ?? {});
  const count = entries.length;

  useLayoutEffect(() => {
    const area = ref.current?.parentElement;
    area?.style.setProperty("--plugin-bars", String(count));
    return () => void area?.style.removeProperty("--plugin-bars");
  }, [count]);

  if (!count) {
    return null;
  }
  return (
    <div ref={ref} className="plugin-bars">
      {entries.map(([pluginId, bar]) => (
        <div key={pluginId} className="plugin-bar" role="status" aria-live="polite">
          <Puzzle size={16} aria-hidden="true" />
          <span className="signature-bar-text">
            <strong className="plugin-bar-name">{bar.plugin}</strong> {bar.text}
          </span>
          {bar.actions.map((action) => (
            <button key={`${action.command}:${action.title}`} type="button" className="button compact" onClick={() => runAction({ pluginId, command: action.command, tabId })}>
              {action.title}
            </button>
          ))}
          <button type="button" className="icon-button" aria-label="Dismiss" title="Dismiss" onClick={() => pluginUi.setBar(tabId, pluginId, null)}>
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}
