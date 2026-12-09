import { useEffect, useRef, useState } from "react";
import { ChevronRight, FileText, Folder } from "lucide-react";
import type { PluginSourcesApi } from "../hooks/usePluginSources";
import "./Plugins.css";

export function SourceSheet({ sources }: { sources: PluginSourcesApi }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const { sheet } = sources;
  const shown = sheet !== null;
  const place = sheet ? `${sheet.source.pluginId}/${sheet.source.source}/${sheet.trail.length}` : "";

  useEffect(() => {
    const dialog = dialogRef.current;
    if (shown && dialog && !dialog.open) {
      dialog.showModal();
    } else if (!shown && dialog?.open) {
      dialog.close();
    }
  }, [shown]);

  useEffect(() => setQuery(""), [place]);

  const busy = !!sheet && (sheet.loading || sheet.opening !== null);

  return (
    <dialog
      ref={dialogRef}
      className="dialog sheet plugin-source"
      onCancel={(event) => {
        event.preventDefault();
        sources.close();
      }}
    >
      {sheet && (
        <>
          <h2>Open from {sheet.source.title}</h2>
          <p className="dialog-hint">This list comes from a plugin, not from Clumsy.</p>
          {sheet.trail.length > 0 && (
            <nav className="plugin-source-trail" aria-label="Folder">
              <button type="button" className="link-button" disabled={busy} onClick={() => sources.back(0)}>
                {sheet.source.title}
              </button>
              {sheet.trail.map((folder, index) => (
                <span key={`${index}:${folder.ref}`} className="plugin-source-crumb">
                  <ChevronRight size={12} aria-hidden="true" />
                  <button type="button" className="link-button" disabled={busy || index === sheet.trail.length - 1} onClick={() => sources.back(index + 1)}>
                    {folder.name}
                  </button>
                </span>
              ))}
            </nav>
          )}
          {sheet.searchable && (
            <form
              className="plugin-source-search"
              onSubmit={(event) => {
                event.preventDefault();
                sources.search(query.trim());
              }}
            >
              <input className="text-input" type="search" aria-label="Search" placeholder="Search" autoCorrect="off" spellCheck={false} value={query} onChange={(event) => setQuery(event.target.value)} />
              <button type="submit" className="button" disabled={busy}>
                Search
              </button>
            </form>
          )}
          <ul className="plugin-source-list" aria-busy={busy}>
            {sheet.items.map((item, index) => (
              <li key={`${index}:${item.ref}`}>
                <button type="button" className="plugin-source-item" disabled={busy} onClick={() => void sources.choose(item)}>
                  {item.folder ? <Folder size={16} aria-label="Folder" /> : <FileText size={16} aria-hidden="true" />}
                  <span className="plugin-source-name">{item.name}</span>
                  {item.detail && <span className="plugin-source-detail">{item.detail}</span>}
                  {sheet.opening === item.ref && <span className="plugin-spinner" aria-label="Opening" />}
                </button>
              </li>
            ))}
            {!sheet.items.length && !sheet.loading && !sheet.error && <li className="plugin-source-empty">{sheet.query ? "Nothing matches." : "Nothing here."}</li>}
            {sheet.loading && (
              <li className="plugin-source-empty" role="status">
                <span className="plugin-spinner" aria-hidden="true" /> Loading…
              </li>
            )}
          </ul>
          {sheet.error && <p className="plugin-problem">{sheet.error}</p>}
          <div className="dialog-actions">
            {sheet.next && (
              <button type="button" className="button" disabled={busy} onClick={() => sources.more()}>
                Show More
              </button>
            )}
            <span className="spacer" />
            <button type="button" className="button" onClick={sources.close}>
              Cancel
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
