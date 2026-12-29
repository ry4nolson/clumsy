import { useEffect, useState } from "react";
import { Code, Ellipsis, EllipsisVertical, FolderOpen, Minus, Moon, PanelLeft, Play, Plus, Printer, Redo2, RotateCw, Save, Search, Sun, Undo2 } from "lucide-react";
import { shortcutFor, type CommandId } from "../lib/commands";
import { hasCustomLabels, pageFromInput, pageLabelOf } from "../lib/pageLabels";
import { usesMacKeys } from "../lib/platform";
import type { MarkdownMode } from "../lib/tabs";
import { usePersistentState } from "../lib/preferences";
import type { ThemeChoice } from "../lib/themes";
import { useToolbarOverflow } from "../hooks/useToolbarOverflow";
import { IconButton } from "./IconButton";
import { ThemeMenu } from "./ThemeMenu";
import { ToolbarOverflow } from "./ToolbarOverflow";
import { toolEntries, type ToolsProps } from "./ToolsGroup";

const zoomPresets = [
  { value: "auto", label: "Automatic" },
  { value: "page-width", label: "Fit width" },
  { value: "page-fit", label: "Fit page" },
  { value: "0.5", label: "50%" },
  { value: "0.75", label: "75%" },
  { value: "1", label: "100%" },
  { value: "1.25", label: "125%" },
  { value: "1.5", label: "150%" },
  { value: "2", label: "200%" },
  { value: "3", label: "300%" },
  { value: "4", label: "400%" },
];

type ToolbarProps = {
  titlebarInset: boolean;
  hasDocument: boolean;
  markdownMode: MarkdownMode | null;
  sidebarOpen: boolean;
  findOpen: boolean;
  darkPages: boolean;
  darkPagesImages: "keep" | "invert";
  onDarkPagesImages: (value: "keep" | "invert") => void;
  pageNumber: number;
  pagesCount: number;
  pageLabels: string[] | null;
  scale: number;
  scaleValue: string;
  tools: ToolsProps;
  onToggleSidebar: () => void;
  onOpen: () => void;
  onSave: () => void;
  onPrint?: () => void;
  onSlideshow?: () => void;
  onPage: (page: number) => void;
  onZoom: (direction: 1 | -1) => void;
  onZoomValue: (value: string) => void;
  onRotate: () => void;
  onToggleFind: () => void;
  onToggleDarkPages: () => void;
  theme: ThemeChoice;
  onTheme: (choice: ThemeChoice) => void;
  onPreviewTheme: (choice: ThemeChoice | null) => void;
  onTouchCommand?: (id: "commandPalette" | "undo" | "redo") => void;
  onToggleSource: () => void;
};

const withShortcut = (label: string, id: CommandId) => {
  const shortcut = shortcutFor(id, usesMacKeys);
  return shortcut ? `${label} (${shortcut})` : label;
};

export function Toolbar(props: ToolbarProps) {
  const { hasDocument, markdownMode, pageNumber, pagesCount, pageLabels, scale, scaleValue } = props;
  const hasFile = hasDocument || !!markdownMode;
  const pageText = pageLabelOf(pageLabels, pageNumber);
  const [pageInput, setPageInput] = useState(pageText);
  const labeled = hasCustomLabels(pageLabels);

  useEffect(() => setPageInput(pageText), [pageText]);

  const isPreset = zoomPresets.some((preset) => preset.value === scaleValue);
  const showImagesChoice = hasDocument && props.darkPages;
  const tools = hasDocument ? toolEntries(props.tools) : [];
  const touch = !!props.onTouchCommand;
  const showDarkPages = hasDocument || !touch;
  const touchOrder = touch ? ["theme", ...(showDarkPages ? ["darkPages"] : []), ...(props.onPrint ? ["print"] : []), ...(hasFile ? ["history"] : [])] : [];
  const order = [...(showImagesChoice ? ["darkImages"] : []), ...tools.map((tool) => tool.key).reverse(), ...(hasDocument ? ["zoom"] : []), ...touchOrder];
  const { toolbar, hidden } = useToolbarOverflow(order);
  const shownTools = tools.filter((tool) => !hidden.has(tool.key));
  const hiddenTools = tools.filter((tool) => hidden.has(tool.key));
  const [toolsRow, setToolsRow] = usePersistentState("clumsy.toolsRow", true);

  const zoomControls = (
    <>
      <IconButton title="Zoom out (⌘−)" onClick={() => props.onZoom(-1)}>
        <Minus size={16} />
      </IconButton>
      <select aria-label="Zoom" value={isPreset ? scaleValue : "custom"} onChange={(event) => props.onZoomValue(event.target.value)}>
        {!isPreset && <option value="custom">{Math.round(scale * 100)}%</option>}
        {zoomPresets.map((preset) => (
          <option key={preset.value} value={preset.value}>
            {preset.label}
          </option>
        ))}
      </select>
      <IconButton title="Zoom in (⌘+)" onClick={() => props.onZoom(1)}>
        <Plus size={16} />
      </IconButton>
      <IconButton title="Rotate Pages Right" onClick={props.onRotate}>
        <RotateCw size={16} />
      </IconButton>
    </>
  );

  const imagesChoice = (
    <select
      aria-label="Images in dark pages"
      title="How images look on dark pages"
      value={props.darkPagesImages}
      onChange={(event) => props.onDarkPagesImages(event.target.value as "keep" | "invert")}
    >
      <option value="keep">Keep images</option>
      <option value="invert">Invert images</option>
    </select>
  );

  const printButton = props.onPrint && (
    <IconButton title={withShortcut("Print", "print")} disabled={!hasFile} onClick={props.onPrint}>
      <Printer size={18} />
    </IconButton>
  );

  const historyButtons = (
    <>
      <IconButton title="Undo" onClick={() => props.onTouchCommand?.("undo")}>
        <Undo2 size={18} />
      </IconButton>
      <IconButton title="Redo" onClick={() => props.onTouchCommand?.("redo")}>
        <Redo2 size={18} />
      </IconButton>
    </>
  );

  const themeMenu = <ThemeMenu theme={props.theme} onTheme={props.onTheme} onPreview={props.onPreviewTheme} />;

  const darkPagesButton = (
    <IconButton title={props.darkPages ? "Light pages" : "Dark pages"} active={props.darkPages} disabled={!hasDocument} onClick={props.onToggleDarkPages}>
      {props.darkPages ? <Sun size={18} /> : <Moon size={18} />}
    </IconButton>
  );

  const hidesTouchButtons = touchOrder.some((key) => hidden.has(key));

  const overflow = (
    <>
      {hidden.has("zoom") && <div className="overflow-row">{zoomControls}</div>}
      {hiddenTools.length > 0 && (
        <div className="overflow-row overflow-tools" onPointerDownCapture={props.tools.onEndDrawing}>
          {hiddenTools.map((tool) => (
            <div key={tool.key} className="toolbar-item">
              {tool.node}
            </div>
          ))}
        </div>
      )}
      {hidden.has("darkImages") && <div className="overflow-row">{imagesChoice}</div>}
      {hidesTouchButtons && (
        <div className="overflow-row">
          {hidden.has("history") && historyButtons}
          {hidden.has("print") && printButton}
          {hidden.has("darkPages") && darkPagesButton}
          {hidden.has("theme") && themeMenu}
        </div>
      )}
    </>
  );

  return (
    <>
      <header ref={toolbar} className={`toolbar${props.titlebarInset ? " titlebar-inset" : ""}`} data-tauri-drag-region>
        <div className="toolbar-group" data-tauri-drag-region>
          <IconButton title={withShortcut("Toggle sidebar", "toggleSidebar")} active={props.sidebarOpen} disabled={!hasFile} onClick={props.onToggleSidebar}>
            <PanelLeft size={18} />
          </IconButton>
          <IconButton title={withShortcut("Open", "open")} onClick={props.onOpen}>
            <FolderOpen size={18} />
          </IconButton>
          <IconButton title={withShortcut("Save", "save")} disabled={!hasFile} onClick={props.onSave}>
            <Save size={18} />
          </IconButton>
          {props.onPrint && !hidden.has("print") && (
            <div className="toolbar-item" data-tauri-drag-region data-overflow-key="print">
              {printButton}
            </div>
          )}
          {props.onSlideshow && (
            <IconButton title={withShortcut("Start slideshow", "startSlideshow")} disabled={!hasDocument} onClick={props.onSlideshow}>
              <Play size={18} />
            </IconButton>
          )}
        </div>

        {hasDocument && (
          <>
            <div className="toolbar-group" data-tauri-drag-region>
              <form
                className="page-nav"
                onSubmit={(event) => {
                  event.preventDefault();
                  const page = pageFromInput(pageInput, pageLabels, pagesCount);
                  if (page) {
                    props.onPage(page);
                  }
                  setPageInput(pageText);
                }}
              >
                <input
                  aria-label={labeled ? "Page label or number" : "Page number"}
                  inputMode={labeled ? "text" : "numeric"}
                  className={labeled ? "labeled" : undefined}
                  value={pageInput}
                  onChange={(event) => setPageInput(event.target.value)}
                  onBlur={() => setPageInput(pageText)}
                  onFocus={(event) => event.target.select()}
                />
                <span>{labeled && pageText !== String(pageNumber) ? `(${pageNumber} of ${pagesCount})` : `/ ${pagesCount}`}</span>
              </form>
            </div>

            {!hidden.has("zoom") && (
              <div className="toolbar-group" data-tauri-drag-region data-overflow-key="zoom">
                {zoomControls}
              </div>
            )}

            {shownTools.length > 0 && (
              <div className="toolbar-group tools" data-tauri-drag-region onPointerDownCapture={props.tools.onEndDrawing}>
                {shownTools.map((tool) => (
                  <div key={tool.key} className="toolbar-item" data-tauri-drag-region data-overflow-key={tool.key}>
                    {tool.node}
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        <div className="toolbar-group end" data-tauri-drag-region>
          {touch && hasFile && !hidden.has("history") && (
            <div className="toolbar-item" data-overflow-key="history">
              {historyButtons}
            </div>
          )}
          {markdownMode && (
            <IconButton title={withShortcut("Markdown source", "toggleMarkdownSource")} active={markdownMode === "source"} onClick={props.onToggleSource}>
              <Code size={18} />
            </IconButton>
          )}
          {hidden.size > 0 && touch && (
            <IconButton title="More" active={toolsRow} onClick={() => setToolsRow(!toolsRow)}>
              <Ellipsis size={18} />
            </IconButton>
          )}
          {hidden.size > 0 && !touch && <ToolbarOverflow active={hidden.has(props.tools.tool)}>{overflow}</ToolbarOverflow>}
          {showImagesChoice && !hidden.has("darkImages") && (
            <div className="toolbar-item" data-overflow-key="darkImages">
              {imagesChoice}
            </div>
          )}
          {!hidden.has("theme") && (
            <div className="toolbar-item" data-overflow-key="theme">
              {themeMenu}
            </div>
          )}
          {showDarkPages && !hidden.has("darkPages") && (
            <div className="toolbar-item" data-overflow-key="darkPages">
              {darkPagesButton}
            </div>
          )}
          <IconButton title={withShortcut("Find", "find")} active={props.findOpen} disabled={!hasFile} onClick={props.onToggleFind}>
            <Search size={18} />
          </IconButton>
          {props.onTouchCommand && (
            <IconButton title="All commands" onClick={() => props.onTouchCommand?.("commandPalette")}>
              <EllipsisVertical size={18} />
            </IconButton>
          )}
        </div>
      </header>
      {touch && toolsRow && hidden.size > 0 && <div className="toolbar-row">{overflow}</div>}
    </>
  );
}
