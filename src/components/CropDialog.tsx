import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { cropResult, describeSize, isWholePage, MIN_CROP_POINTS, paperFor, paperSizes, WHOLE_PAGE, type CropRect, type PaperSize } from "../lib/cropPlan";
import { detectContent, renderCropPreview } from "../lib/cropRender";
import { CropStage } from "./CropStage";
import "./Crop.css";

export type CropRequest = { doc: PDFDocumentProxy; pages: number[]; pagesCount: number; pageName: string };

type CropDialogProps = {
  request: CropRequest | null;
  onApply: (pages: number[], rect: CropRect, paper: PaperSize | null) => void;
  onClose: () => void;
};

const PAPER_KEY = "clumsy.cropPaper";
const PREVIEW = { width: 440, height: 360 };
const SAME = "same";

const readPaper = () => {
  const stored = localStorage.getItem(PAPER_KEY);
  return stored && paperFor(stored) ? stored : SAME;
};

function resultText(page: { width: number; height: number }, rect: CropRect, paperId: string) {
  const paper = paperFor(paperId);
  const result = cropResult(page.width, page.height, rect, paper);
  if (!paper) {
    return `Each page becomes ${describeSize(result.page)}.`;
  }
  const fit = result.scale < 1 ? `shrunk to ${Math.round(result.scale * 100)}% to fit` : "centered at actual size";
  return `${describeSize(result.page)} page, the crop ${fit}.`;
}

export function CropDialog({ request, onApply, onClose }: CropDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [rect, setRect] = useState<CropRect>(WHOLE_PAGE);
  const [paperId, setPaperId] = useState(SAME);
  const [allPages, setAllPages] = useState(false);
  const [page, setPage] = useState<{ width: number; height: number } | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const fitToContent = async (current: CropRequest) => {
    setDetecting(true);
    setMessage(null);
    try {
      const found = await detectContent(current.doc, current.pages[0]);
      if (found) {
        setRect(found);
      } else {
        setMessage("This page looks blank, so there's nothing to fit.");
      }
    } catch {
      setMessage("Clumsy couldn't read this page's content.");
    } finally {
      setDetecting(false);
    }
  };

  useEffect(() => {
    const dialog = dialogRef.current;
    if (request && dialog && !dialog.open) {
      setRect(WHOLE_PAGE);
      setPaperId(readPaper());
      setAllPages(false);
      setPage(null);
      setMessage(null);
      dialog.showModal();
      const canvas = canvasRef.current;
      if (canvas) {
        renderCropPreview(request.doc, request.pages[0], canvas, PREVIEW)
          .then((size) => {
            setPage(size);
            return fitToContent(request);
          })
          .catch(() => setMessage("Clumsy couldn't show this page."));
      }
    } else if (!request && dialog?.open) {
      if (dialog.contains(document.activeElement)) {
        (document.activeElement as HTMLElement).blur();
      }
      dialog.close();
      if (canvasRef.current) {
        canvasRef.current.width = 0;
        canvasRef.current.height = 0;
      }
    }
  }, [request]);

  const paper = paperFor(paperId);
  const targets = request ? (allPages ? Array.from({ length: request.pagesCount }, (_, index) => index) : request.pages) : [];
  const canApply = !!page && !detecting && (!!paper || !isWholePage(rect));
  const fitted = page && Math.min(PREVIEW.width / page.width, PREVIEW.height / page.height);
  const stage = page && fitted ? { width: Math.round(page.width * fitted), height: Math.round(page.height * fitted) } : PREVIEW;
  const chosenName = request && (request.pages.length > 1 ? `${request.pages.length} selected pages` : request.pageName);

  return (
    <dialog
      ref={dialogRef}
      className="dialog sheet crop-dialog"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <form
        method="dialog"
        onSubmit={(event) => {
          event.preventDefault();
          if (canApply) {
            localStorage.setItem(PAPER_KEY, paperId);
            onApply(targets, rect, paper);
          }
        }}
      >
        <h2>Crop Pages</h2>
        <p className="dialog-hint">Drag the box to choose what to keep. Pick a page size to fit the crop on a label or sheet.</p>
        <div className="crop-preview">
          <CropStage
            rect={rect}
            width={stage.width}
            height={stage.height}
            minSize={page ? { width: MIN_CROP_POINTS / page.width, height: MIN_CROP_POINTS / page.height } : { width: 0.05, height: 0.05 }}
            onChange={setRect}
          >
            <canvas ref={canvasRef} className="crop-canvas" />
          </CropStage>
        </div>
        <div className="crop-tools">
          <button type="button" className="button" disabled={!page || detecting} onClick={() => request && fitToContent(request)}>
            Fit to Content
          </button>
          <button type="button" className="button" disabled={!page || isWholePage(rect)} onClick={() => setRect(WHOLE_PAGE)}>
            Whole Page
          </button>
          <span className="crop-size">{page ? describeSize({ width: (rect.right - rect.left) * page.width, height: (rect.bottom - rect.top) * page.height }) : ""}</span>
        </div>
        <div className="label-form">
          <label className="label-form-name" htmlFor="crop-pages">
            Pages
          </label>
          <select id="crop-pages" className="text-input" value={allPages ? "all" : "chosen"} onChange={(event) => setAllPages(event.target.value === "all")}>
            <option value="chosen">{chosenName}</option>
            {request && request.pagesCount > request.pages.length && <option value="all">All {request.pagesCount} pages</option>}
          </select>
          <label className="label-form-name" htmlFor="crop-paper">
            Page size
          </label>
          <select id="crop-paper" className="text-input" value={paperId} onChange={(event) => setPaperId(event.target.value)}>
            <option value={SAME}>Same as the crop</option>
            {paperSizes.map((size) => (
              <option key={size.id} value={size.id}>
                {size.name}
              </option>
            ))}
          </select>
          <span className="label-form-name">Result</span>
          <output className="label-form-preview">{message ?? (page ? resultText(page, rect, paperId) : "Loading the page…")}</output>
        </div>
        <div className="dialog-actions">
          <span className="spacer" />
          <button type="button" className="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button primary" disabled={!canApply}>
            Crop
          </button>
        </div>
      </form>
    </dialog>
  );
}
