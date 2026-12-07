import type { PdfViewerApi } from "../hooks/usePdfViewer";
import type { EditorUiState } from "../lib/editorManagers";
import { ArrangeBar } from "./ArrangeBar";
import { EditorUndoBar } from "./EditorSheets";
import { SelectionBar } from "./SelectionBar";

export function ViewerBars({ viewer, active, editorState, onUndo }: { viewer: PdfViewerApi; active: boolean; editorState: EditorUiState; onUndo: () => void }) {
  return (
    <>
      <EditorUndoBar editorUi={viewer.editorUi} removed={editorState.removed} onUndo={onUndo} />
      <SelectionBar viewer={viewer} active={active} />
      {active && <ArrangeBar count={editorState.markupSelectionCount} onArrange={(arrangement) => viewer.editorUi?.markup?.arrange(arrangement)} />}
    </>
  );
}
