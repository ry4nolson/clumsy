import { useEffect, useRef, useState } from "react";
import type { TabSnapshot } from "../components/DocumentTab";
import type { CommandId } from "../lib/commands";
import { measureCommands, shapeCommands } from "../lib/contextTools";
import { isTouchDevice, sidebarFits } from "../lib/drawer";
import { colorFromHex, type MarkupStyle, type ShapeKind } from "../lib/markup";
import { arrangeCommands, arrangeMinimum, type Arrangement } from "../lib/markupArrange";
import { parseDepth, type MeasureChoice, type VolumeSettings } from "../lib/measure";
import { SET_SCALE_EVENT } from "../lib/scaleQuestion";
import { MARKUP_PARAMS_KEY, cleanMarkupParams, defaultMarkupParams, paramsOfMarkup, readMarkupParams, rememberStamp, type MarkupParams, type TextMode } from "../lib/markupParams";
import { showMessage } from "../lib/platform";
import { usePersistentState } from "../lib/preferences";
import { useMarkupExport } from "./useMarkupExport";
import type { EditorParams, PdfViewerApi } from "./usePdfViewer";
import { useToolChest } from "./useToolChest";

const shapesByCommand = new Map(Object.entries(shapeCommands).map(([shape, id]) => [id, shape as ShapeKind]));
const measuresByCommand = new Map(Object.entries(measureCommands).map(([measure, id]) => [id, measure as MeasureChoice]));

function styleChange(patch: Partial<MarkupParams>): Partial<MarkupStyle> {
  return {
    ...(patch.color !== undefined && { color: colorFromHex(patch.color) }),
    ...(patch.fill !== undefined && { fill: patch.fill }),
    ...(patch.width !== undefined && { width: patch.width }),
    ...(patch.opacity !== undefined && { opacity: patch.opacity }),
  };
}

function volumeChange(patch: Partial<MarkupParams>): Partial<VolumeSettings> | null {
  const depth = patch.depth === undefined ? null : parseDepth(patch.depth);
  if (depth === null && patch.volumeUnit === undefined) {
    return null;
  }
  return { ...(depth !== null && { depth }), ...(patch.volumeUnit !== undefined && { unit: patch.volumeUnit }) };
}

type MarkupHost = {
  runCommand: (id: CommandId, options?: { pages?: number[] }) => void;
  showMarkups: () => void;
  showToolChest: () => void;
  editorParams: () => EditorParams;
  documentName: () => string;
};

export function useMarkupControls(activeViewer: () => PdfViewerApi | undefined, snapshot: TabSnapshot | undefined, host: MarkupHost) {
  const [stored, setStored] = usePersistentState<MarkupParams>(MARKUP_PARAMS_KEY, defaultMarkupParams);
  const [pickerOpen, setPickerOpen] = useState(false);
  const params = cleanMarkupParams(stored);
  const selection = snapshot?.markupSelection ?? null;
  const shown = selection ? paramsOfMarkup(params, selection) : params;
  const { runExportCommand } = useMarkupExport(activeViewer, host.documentName);
  const chest = useToolChest({ activeViewer, snapshot, params, editorParams: host.editorParams, showToolChest: host.showToolChest });
  const latest = useRef({ activeViewer, host });
  latest.current = { activeViewer, host };

  useEffect(() => {
    const onStorage = (event: StorageEvent) => event.key === MARKUP_PARAMS_KEY && setStored(readMarkupParams());
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [setStored]);

  useEffect(() => {
    const onSetScale = (event: Event) => {
      if (event.target === latest.current.activeViewer()?.containerRef.current) {
        latest.current.host.runCommand("setScale", { pages: (event as CustomEvent<{ pages: number[] }>).detail.pages });
      }
    };
    window.addEventListener(SET_SCALE_EVENT, onSetScale);
    return () => window.removeEventListener(SET_SCALE_EVENT, onSetScale);
  }, []);

  const remember = (patch: Partial<MarkupParams>) => setStored(cleanMarkupParams({ ...readMarkupParams(), ...patch }));

  const change = (patch: Partial<MarkupParams>) => {
    const markup = selection && activeViewer()?.editorUi?.markup;
    const volume = volumeChange(patch);
    if (markup && (volume ? markup.setVolume(volume) : markup.restyle(styleChange(patch)))) {
      return;
    }
    remember(patch);
  };

  const chooseShape = (shape: ShapeKind) => {
    remember({ shape });
    activeViewer()?.setMarkupTool({ kind: "shape", shape });
  };

  const chooseMeasure = (measure: MeasureChoice) => {
    remember({ measure });
    if (!isTouchDevice || sidebarFits()) {
      host.showMarkups();
    }
    activeViewer()?.setMarkupTool(measure === "fill" ? { kind: "measure", measure: "measure-area", fill: true } : { kind: "measure", measure });
  };

  const chooseTextMode = (mode: TextMode) => {
    remember({ textMode: mode });
    const viewer = activeViewer();
    if (mode === "highlight") {
      viewer?.setTool("highlight");
    } else {
      viewer?.setMarkupTool({ kind: "text", text: mode });
    }
  };

  const pickStamp = (id: string) => {
    rememberStamp(id);
    setPickerOpen(false);
    activeViewer()?.setMarkupTool({ kind: "stamp", stamp: id });
  };

  const arrange = (arrangement: Arrangement) => {
    if (!activeViewer()?.editorUi?.markup?.arrange(arrangement)) {
      const count = arrangeMinimum(arrangement) === 3 ? "three" : "two";
      void showMessage(`Select ${count} or more markups on one page first. Click one with the Select tool, then Shift-click the others.`, "Align and Distribute");
    }
  };

  const runMarkupCommand = (id: CommandId) => {
    const shape = shapesByCommand.get(id);
    const measure = measuresByCommand.get(id);
    const arrangement = arrangeCommands[id];
    if (chest.runChestCommand(id)) {
      return true;
    }
    if (arrangement) {
      arrange(arrangement);
    } else if (shape) {
      chooseShape(shape);
    } else if (measure) {
      chooseMeasure(measure);
    } else if (id === "showMarkups") {
      host.showMarkups();
    } else if (id === "toolSelectMarkups") {
      activeViewer()?.setMarkupTool({ kind: "pick" });
    } else if (id === "toolStamp") {
      setPickerOpen(true);
    } else if (id === "toolHighlight" || id === "toolUnderline" || id === "toolStrikeout") {
      chooseTextMode(id === "toolHighlight" ? "highlight" : id === "toolUnderline" ? "underline" : "strikeout");
    } else if (id === "underlineSelection" || id === "strikeoutSelection") {
      activeViewer()?.editorUi?.markup?.applyText(id === "underlineSelection" ? "underline" : "strikeout");
    } else {
      return runExportCommand(id);
    }
    return true;
  };

  return {
    params: shown,
    volumeSelected: selection?.kind === "measure-volume",
    change,
    chooseShape,
    chooseMeasure,
    chooseTextMode,
    runMarkupCommand,
    chest,
    picker: { open: pickerOpen, color: params.color, onPick: pickStamp, onClose: () => setPickerOpen(false) },
  };
}

export type MarkupControls = ReturnType<typeof useMarkupControls>;
