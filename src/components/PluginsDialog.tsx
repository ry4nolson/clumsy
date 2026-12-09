import { useEffect, useRef, useSyncExternalStore } from "react";
import type { PluginsApi } from "../hooks/usePlugins";
import type { PluginEntry } from "../lib/plugins/registry";
import { type LogLine, pluginUi } from "../lib/plugins/uiStore";
import "./Plugins.css";

const safeModeText = "Plugins are off for this session. Quit and open Clumsy again to turn them back on.";

function PluginLog({ pluginId, lines }: { pluginId: string; lines: LogLine[] }) {
  return (
    <details className="plugin-log">
      <summary>Log{lines.length ? ` (${lines.length})` : ""}</summary>
      {lines.length ? (
        <>
          <pre>
            {lines.map((line, index) => (
              <span key={index} className={`plugin-log-line ${line.level}`}>
                {`${new Date(line.at).toLocaleTimeString()}  ${line.text}\n`}
              </span>
            ))}
          </pre>
          <button type="button" className="button small" onClick={() => pluginUi.clearLog(pluginId)}>
            Clear Log
          </button>
        </>
      ) : (
        <p className="dialog-hint">Nothing logged in this window yet.</p>
      )}
    </details>
  );
}

function PluginRow({ entry, lines, plugins }: { entry: PluginEntry; lines: LogLine[]; plugins: PluginsApi }) {
  const { manifest } = entry;
  return (
    <li className="plugin-row">
      <div className="plugin-head">
        <div className="plugin-title">
          <strong>{entry.name}</strong>
          <span className="plugin-meta">{manifest ? `${manifest.version} · ${manifest.publisher}` : entry.id}</span>
          {entry.folder && <span className="signature-note">From a folder</span>}
        </div>
        <label className="checkbox plugin-switch">
          <input type="checkbox" checked={entry.enabled} disabled={!manifest} onChange={(event) => void plugins.setEnabled(entry.id, event.target.checked)} />
          On
        </label>
      </div>
      {entry.problem && <p className="plugin-problem">{entry.problem}</p>}
      {entry.grants.length > 0 && (
        <ul className="plugin-grants">
          {entry.grants.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      {entry.permissions.includes("auth") && (
        <p className="plugin-sign-in">
          {entry.signedIn ? "Signed in." : "Not signed in. Its commands ask you to sign in when they need to."}
          {entry.signedIn && (
            <button type="button" className="button small" onClick={() => void plugins.signOut(entry.id)}>
              Sign Out
            </button>
          )}
        </p>
      )}
      {entry.permissions.includes("links") && (
        <p className="plugin-sign-in">
          {entry.links === true ? "Opens clumsy:// links." : entry.links === false ? "Doesn't open clumsy:// links." : "Asks the first time you follow one of its clumsy:// links."}
          <button type="button" className="button small" onClick={() => void plugins.setLinks(entry.id, entry.links !== true)}>
            {entry.links === true ? "Stop Opening Links" : "Allow Links…"}
          </button>
        </p>
      )}
      <div className="plugin-foot">
        <PluginLog pluginId={entry.id} lines={lines} />
        <button type="button" className="button small" onClick={() => void plugins.remove(entry.id)}>
          Remove…
        </button>
      </div>
    </li>
  );
}

export function PluginsDialog({ plugins }: { plugins: PluginsApi }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const logs = useSyncExternalStore(pluginUi.subscribe, () => pluginUi.getState().logs);
  const open = plugins.managing;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (open && dialog && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog?.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className="dialog sheet plugins-sheet"
      onCancel={(event) => {
        event.preventDefault();
        plugins.closeManage();
      }}
    >
      <h2>Plugins</h2>
      {plugins.safeMode && <p className="plugin-problem">{safeModeText}</p>}
      {plugins.entries.length ? (
        <ul className="plugin-list">
          {plugins.entries.map((entry) => (
            <PluginRow key={entry.id} entry={entry} lines={logs[entry.id] ?? []} plugins={plugins} />
          ))}
        </ul>
      ) : (
        <p className="dialog-hint">No plugins are installed. A plugin is a .clumsyplugin file: choose Install Plugin, or drop one on the window. Only install plugins from people you trust.</p>
      )}
      <div className="dialog-actions">
        <button type="button" className="button" onClick={() => void plugins.install()}>
          Install Plugin…
        </button>
        <button type="button" className="button" onClick={() => void plugins.loadFolder()}>
          Load from Folder…
        </button>
        {plugins.entries.some((entry) => entry.folder) && (
          <button type="button" className="button" onClick={() => void plugins.reload()}>
            Reload
          </button>
        )}
        <span className="spacer" />
        <button type="button" className="button primary" onClick={plugins.closeManage}>
          Done
        </button>
      </div>
    </dialog>
  );
}
