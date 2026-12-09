import { useSyncExternalStore } from "react";
import type { PluginsApi } from "../hooks/usePlugins";
import { pluginUi } from "../lib/plugins/uiStore";
import { PluginFormSheet } from "./PluginFormSheet";
import { PluginsDialog } from "./PluginsDialog";
import { SourceSheet } from "./SourceSheet";
import "./Plugins.css";

export function PluginSheets({ plugins }: { plugins: PluginsApi }) {
  const { forms, progress } = useSyncExternalStore(pluginUi.subscribe, pluginUi.getState);
  if (!plugins.available) {
    return null;
  }
  return (
    <>
      <PluginsDialog plugins={plugins} />
      <PluginFormSheet request={forms[0] ?? null} />
      <SourceSheet sources={plugins.sources} />
      {progress.length > 0 && (
        <div className="plugin-progress" role="status" aria-live="polite">
          {progress.map((item) => (
            <span key={`${item.pluginId}:${item.id}`} className="plugin-progress-item">
              <span className="plugin-spinner" aria-hidden="true" />
              {item.label}
              {item.cancel && (
                <button type="button" className="button small" onClick={item.cancel}>
                  Cancel
                </button>
              )}
            </span>
          ))}
        </div>
      )}
    </>
  );
}
